/**
 * RSS を取得して data/articles.json を更新する（Node.js 18+）
 * - 有料APIなし
 * - フィード単位で失敗しても全体は続行
 * - 古い記事は retentionDays で削除
 *
 * 使い方: node scripts/fetch-rss.mjs
 */
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const DATA_DIR = path.join(ROOT, "data");

const USER_AGENT = "TakakuShimbunBot/1.0 (+https://github.com/; educational ASEP project)";

function stripHtml(text) {
  let value = String(text || "").replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1");
  // 実体参照を先に戻してからタグ除去（&lt;p&gt; 対策）
  value = value
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCharCode(parseInt(n, 16)));
  value = value.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
  return value;
}

function decodeXml(text) {
  return stripHtml(text);
}

function firstMatch(block, patterns) {
  for (const pattern of patterns) {
    const m = block.match(pattern);
    if (m && m[1]) return decodeXml(m[1]);
  }
  return "";
}

function parseRssItems(xml) {
  const items = [];
  const chunks = xml.split(/<item[\s>]/i).slice(1);
  for (const chunk of chunks) {
    const block = chunk.split(/<\/item>/i)[0] || "";
    const title = firstMatch(block, [/<title[^>]*>([\s\S]*?)<\/title>/i]);
    const link = firstMatch(block, [/<link[^>]*>([\s\S]*?)<\/link>/i, /<guid[^>]*>([\s\S]*?)<\/guid>/i]);
    const summary = firstMatch(block, [
      /<description[^>]*>([\s\S]*?)<\/description>/i,
      /<content:encoded[^>]*>([\s\S]*?)<\/content:encoded>/i,
      /<summary[^>]*>([\s\S]*?)<\/summary>/i,
    ]);
    const publishedAt = firstMatch(block, [
      /<pubDate[^>]*>([\s\S]*?)<\/pubDate>/i,
      /<published[^>]*>([\s\S]*?)<\/published>/i,
      /<dc:date[^>]*>([\s\S]*?)<\/dc:date>/i,
      /<updated[^>]*>([\s\S]*?)<\/updated>/i,
    ]);
    if (!title || !link) continue;
    items.push({ title, link: link.trim(), summary, publishedAt });
  }

  // Atom も最低限対応
  if (!items.length) {
    const entries = xml.split(/<entry[\s>]/i).slice(1);
    for (const chunk of entries) {
      const block = chunk.split(/<\/entry>/i)[0] || "";
      const title = firstMatch(block, [/<title[^>]*>([\s\S]*?)<\/title>/i]);
      const linkMatch =
        block.match(/<link[^>]*href=["']([^"']+)["'][^>]*>/i) ||
        block.match(/<link[^>]*>([\s\S]*?)<\/link>/i);
      const link = linkMatch ? decodeXml(linkMatch[1]) : "";
      const summary = firstMatch(block, [
        /<summary[^>]*>([\s\S]*?)<\/summary>/i,
        /<content[^>]*>([\s\S]*?)<\/content>/i,
      ]);
      const publishedAt = firstMatch(block, [
        /<published[^>]*>([\s\S]*?)<\/published>/i,
        /<updated[^>]*>([\s\S]*?)<\/updated>/i,
      ]);
      if (!title || !link) continue;
      items.push({ title, link: link.trim(), summary, publishedAt });
    }
  }

  return items;
}

function toIsoDate(value) {
  if (!value) return new Date().toISOString();
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return new Date().toISOString();
  return d.toISOString();
}

function makeId(feedId, link) {
  const hash = createHash("sha256").update(`${feedId}|${link}`).digest("hex").slice(0, 12);
  return `${feedId}-${hash}`;
}

function pickSize(index) {
  if (index === 0) return "hero";
  if (index < 3) return "large";
  if (index % 4 === 0) return "small";
  return "medium";
}

async function readJson(filePath, fallback) {
  try {
    const text = await fs.readFile(filePath, "utf8");
    return JSON.parse(text);
  } catch {
    return fallback;
  }
}

async function fetchFeed(feed) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 20000);
  try {
    const response = await fetch(feed.url, {
      headers: { "User-Agent": USER_AGENT, Accept: "application/rss+xml, application/xml, text/xml, */*" },
      signal: controller.signal,
    });
    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }
    const xml = await response.text();
    return parseRssItems(xml);
  } finally {
    clearTimeout(timer);
  }
}

async function main() {
  const feedsData = await readJson(path.join(DATA_DIR, "feeds.json"), { feeds: [] });
  const meta = await readJson(path.join(DATA_DIR, "meta.json"), {
    retentionDays: 7,
    launchDate: "2026-04-01",
    issueNumber: 1,
  });
  const existing = await readJson(path.join(DATA_DIR, "articles.json"), { articles: [] });

  const enabledFeeds = (feedsData.feeds || []).filter(
    (f) => f.enabled && f.status === "confirmed" && f.url
  );

  const collected = [];
  const report = [];

  for (const feed of enabledFeeds) {
    try {
      const items = await fetchFeed(feed);
      const mapped = items.slice(0, 12).map((item, index) => ({
        id: makeId(feed.id, item.link),
        title: item.title.slice(0, 200),
        genreId: feed.genreId,
        source: feed.name,
        sourceUrl: item.link,
        publishedAt: toIsoDate(item.publishedAt),
        summary: (item.summary || "").slice(0, 280),
        featured: index === 0,
        size: pickSize(index),
        demo: false,
        feedId: feed.id,
      }));
      collected.push(...mapped);
      report.push({ id: feed.id, ok: true, count: mapped.length });
      console.log(`[ok] ${feed.id}: ${mapped.length} items`);
    } catch (error) {
      report.push({ id: feed.id, ok: false, error: String(error.message || error) });
      console.warn(`[fail] ${feed.id}: ${error.message || error}`);
    }
  }

  const byId = new Map();

  // 既存（デモ含む）をいったん載せる
  for (const article of existing.articles || []) {
    byId.set(article.id, article);
  }

  // 新規取得で上書き
  for (const article of collected) {
    byId.set(article.id, article);
  }

  const retentionDays = meta.retentionDays || 7;
  const cutoff = Date.now() - retentionDays * 24 * 60 * 60 * 1000;

  let articles = Array.from(byId.values()).filter((article) => {
    const t = new Date(article.publishedAt).getTime();
    if (Number.isNaN(t)) return true;
    // デモ記事は実データがまだ少ないジャンルの穴埋めとして残す
    if (article.demo) return true;
    return t >= cutoff;
  });

  const realCount = articles.filter((a) => !a.demo).length;
  if (realCount >= 20) {
    // 実データが十分ならデモは外す（ただしデモ専用ジャンルが空になる場合は残す）
    const genresWithReal = new Set(articles.filter((a) => !a.demo).map((a) => a.genreId));
    articles = articles.filter((a) => !a.demo || !genresWithReal.has(a.genreId));
  }

  articles.sort((a, b) => new Date(b.publishedAt) - new Date(a.publishedAt));

  const now = new Date();
  // 日本時間の日付で号数を更新（起動日からの日数）
  const launch = new Date(meta.launchDate || "2026-04-01T00:00:00+09:00");
  const issueNumber = Math.max(1, Math.floor((now - launch) / (24 * 60 * 60 * 1000)) + 1);

  const payload = {
    generatedAt: now.toISOString(),
    fetchReport: report,
    articles,
  };

  await fs.writeFile(path.join(DATA_DIR, "articles.json"), JSON.stringify(payload, null, 2) + "\n", "utf8");

  const nextMeta = {
    ...meta,
    updatedAt: now.toISOString(),
    issueNumber,
  };
  await fs.writeFile(path.join(DATA_DIR, "meta.json"), JSON.stringify(nextMeta, null, 2) + "\n", "utf8");

  const ok = report.filter((r) => r.ok).length;
  const fail = report.filter((r) => !r.ok).length;
  console.log(`Done. feeds ok=${ok} fail=${fail} articles=${articles.length} issue=${issueNumber}`);
}

main().catch((error) => {
  console.error("Fatal:", error);
  process.exit(1);
});
