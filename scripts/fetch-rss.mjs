/**
 * RSS と Wikipedia の要約を取得して data/articles.json を更新する（Node.js 18+）
 * - 有料APIなし・APIキーなし
 * - 利用条件を確認したフィード（feeds.json の status:"confirmed" かつ enabled:true）だけ取得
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

// Wikimedia の API は連絡先入りの User-Agent を求めている。ブラウザを装わない。
const USER_AGENT = "TakakuShimbunBot/1.0 (educational high school project; https://github.com/)";
const WIKI_LICENSE = "CC BY-SA 4.0";
const WIKI_LICENSE_URL = "https://creativecommons.org/licenses/by-sa/4.0/deed.ja";
const KNOWLEDGE_PER_GENRE_PER_DAY = 3;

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
    const bytes = new Uint8Array(await response.arrayBuffer());
    const head = new TextDecoder("latin1").decode(bytes.slice(0, 200));
    const declared =
      head.match(/encoding=["']([\w-]+)["']/i)?.[1] ||
      (response.headers.get("content-type") || "").match(/charset=([\w-]+)/i)?.[1] ||
      "utf-8";
    let xml;
    try {
      xml = new TextDecoder(declared.toLowerCase()).decode(bytes);
    } catch {
      xml = new TextDecoder("utf-8").decode(bytes);
    }
    return parseRssItems(xml);
  } finally {
    clearTimeout(timer);
  }
}

function routeGenre(feed, title) {
  for (const route of feed.routes || []) {
    if ((route.keywords || []).some((word) => title.includes(word))) return route.genreId;
  }
  return feed.genreId;
}

function trimSummary(text, max) {
  const value = String(text || "").trim();
  if (value.length <= max) return value;
  const cut = value.slice(0, max);
  const lastStop = Math.max(cut.lastIndexOf("。"), cut.lastIndexOf(". "));
  return (lastStop > max * 0.5 ? cut.slice(0, lastStop + 1) : cut) + "…";
}

// REST API の extract は読み・注記の括弧を落とすため、空白や読点が残る
function cleanWikiExtract(text) {
  return String(text || "")
    .replace(/（[\s、，,]*）/g, "")
    .replace(/（[\s、，,]+/g, "（")
    .replace(/[\s、，,]+）/g, "）")
    .replace(/、{2,}/g, "、")
    .replace(/([^\x00-\x7F])\s+(?=[^\x00-\x7F])/g, "$1")
    .replace(/\s+/g, " ")
    .trim();
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// Wikimedia は短時間の連続アクセスに 429 を返すので、間隔をあけて再試行する
async function fetchWikiJson(url) {
  for (let attempt = 0; attempt < 4; attempt++) {
    await sleep(attempt === 0 ? 400 : 3000 * attempt);
    try {
      return await fetchJson(url);
    } catch (error) {
      if (!String(error.message).includes("429") || attempt === 3) throw error;
    }
  }
}

async function fetchJson(url) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15000);
  try {
    const response = await fetch(url, {
      headers: { "User-Agent": USER_AGENT, Accept: "application/json" },
      signal: controller.signal,
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return await response.json();
  } finally {
    clearTimeout(timer);
  }
}

function dayIndexJst(date) {
  return Math.floor((date.getTime() + 9 * 60 * 60 * 1000) / (24 * 60 * 60 * 1000));
}

async function fetchKnowledge(topicsData, now) {
  const day = dayIndexJst(now);
  const collected = [];
  const report = [];
  for (const [genreId, titles] of Object.entries(topicsData.topics || {})) {
    if (!titles.length) continue;
    const count = Math.min(KNOWLEDGE_PER_GENRE_PER_DAY, titles.length);
    for (let k = 0; k < count; k++) {
      const title = titles[(day * count + k) % titles.length];
      try {
        const data = await fetchWikiJson(
          `https://ja.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(title)}`
        );
        if (data.type !== "standard" || !data.extract) throw new Error(`type=${data.type}`);
        const pageUrl = data.content_urls?.desktop?.page || `https://ja.wikipedia.org/wiki/${encodeURIComponent(title)}`;
        collected.push({
          id: `wiki-${createHash("sha256").update(data.title).digest("hex").slice(0, 12)}`,
          kind: "knowledge",
          title: data.title,
          genreId,
          source: "Wikipedia日本語版",
          sourceUrl: pageUrl,
          publishedAt: now.toISOString(),
          summary: trimSummary(cleanWikiExtract(data.extract), 220),
          license: WIKI_LICENSE,
          licenseUrl: WIKI_LICENSE_URL,
          attribution: `Wikipedia日本語版「${data.title}」の冒頭を一部抜粋`,
          feedId: "wikipedia",
        });
      } catch (error) {
        report.push({ id: `wikipedia:${title}`, ok: false, error: String(error.message || error) });
        console.warn(`[fail] wikipedia ${title}: ${error.message || error}`);
      }
    }
  }
  report.unshift({ id: "wikipedia", ok: true, count: collected.length });
  console.log(`[ok] wikipedia: ${collected.length} items`);
  return { collected, report };
}

async function main() {
  const feedsData = await readJson(path.join(DATA_DIR, "feeds.json"), { feeds: [] });
  const topicsData = await readJson(path.join(DATA_DIR, "knowledge-topics.json"), { topics: {} });
  const meta = await readJson(path.join(DATA_DIR, "meta.json"), {
    retentionDays: 7,
    launchDate: "2026-12-13",
    issueNumber: 1,
  });
  const existing = await readJson(path.join(DATA_DIR, "articles.json"), { articles: [] });
  const now = new Date();

  const enabledFeeds = (feedsData.feeds || []).filter(
    (f) => f.enabled && f.status === "confirmed" && f.url
  );

  const collected = [];
  const report = [];

  for (const feed of enabledFeeds) {
    try {
      const exclude = feed.excludeKeywords || [];
      const items = (await fetchFeed(feed)).filter((item) => !exclude.some((word) => item.title.includes(word)));
      const mapped = items.slice(0, 12).map((item) => ({
        id: makeId(feed.id, item.link),
        kind: "news",
        title: item.title.slice(0, 200),
        genreId: routeGenre(feed, item.title),
        source: feed.name,
        sourceUrl: item.link,
        publishedAt: toIsoDate(item.publishedAt),
        summary: trimSummary(item.summary, 200),
        license: feed.license || "",
        termsUrl: feed.termsUrl || "",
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

  const knowledge = await fetchKnowledge(topicsData, now);
  collected.push(...knowledge.collected);
  report.push(...knowledge.report);

  // 現在も利用可として登録されている取得元の記事だけ残す（規約上外したものは次回で消える）
  const allowedFeedIds = new Set(enabledFeeds.map((f) => f.id));
  allowedFeedIds.add("wikipedia");

  const knowledgeTitles = new Set(Object.values(topicsData.topics || {}).flat());
  const byId = new Map();
  for (const article of existing.articles || []) {
    if (article.demo || !allowedFeedIds.has(article.feedId)) continue;
    if (article.kind === "knowledge" && !knowledgeTitles.has(article.title)) continue;
    byId.set(article.id, article);
  }
  for (const article of collected) {
    byId.set(article.id, article);
  }

  const retentionDays = meta.retentionDays || 7;
  const cutoff = now.getTime() - retentionDays * 24 * 60 * 60 * 1000;

  const articles = Array.from(byId.values()).filter((article) => {
    const t = new Date(article.publishedAt).getTime();
    return !Number.isNaN(t) && t >= cutoff;
  });
  articles.sort((a, b) => new Date(b.publishedAt) - new Date(a.publishedAt));

  const launch = new Date(`${meta.launchDate || "2026-12-13"}T00:00:00+09:00`);
  const issueNumber = Math.max(1, dayIndexJst(now) - dayIndexJst(launch) + 1);

  const payload = {
    generatedAt: now.toISOString(),
    fetchReport: report,
    articles,
  };
  await fs.writeFile(path.join(DATA_DIR, "articles.json"), JSON.stringify(payload, null, 2) + "\n", "utf8");

  const { tagline, ...restMeta } = meta;
  const nextMeta = { ...restMeta, updatedAt: now.toISOString(), issueNumber };
  await fs.writeFile(path.join(DATA_DIR, "meta.json"), JSON.stringify(nextMeta, null, 2) + "\n", "utf8");

  const ok = report.filter((r) => r.ok).length;
  const fail = report.filter((r) => !r.ok).length;
  console.log(`Done. sources ok=${ok} fail=${fail} articles=${articles.length} issue=${issueNumber}`);
}

main().catch((error) => {
  console.error("Fatal:", error);
  process.exit(1);
});
