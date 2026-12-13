/**
 * 共通ユーティリティ
 * データ読み込み・日付・関連記事など
 */
(function (global) {
  "use strict";

  const DATA_BASE = "data";

  async function fetchJson(path) {
    const response = await fetch(path, { cache: "no-cache" });
    if (!response.ok) {
      throw new Error(`データを読めませんでした: ${path} (${response.status})`);
    }
    return response.json();
  }

  async function loadSiteData() {
    const [meta, genresData, articlesData] = await Promise.all([
      fetchJson(`${DATA_BASE}/meta.json`),
      fetchJson(`${DATA_BASE}/genres.json`),
      fetchJson(`${DATA_BASE}/articles.json`),
    ]);

    const genres = genresData.genres || [];
    const genreMap = Object.fromEntries(genres.map((g) => [g.id, g]));
    const articles = (articlesData.articles || []).slice().sort((a, b) => {
      return new Date(b.publishedAt) - new Date(a.publishedAt);
    });

    return {
      meta,
      genres,
      genreMap,
      articles,
      generatedAt: articlesData.generatedAt || meta.updatedAt,
    };
  }

  function getQueryParam(name) {
    return new URLSearchParams(window.location.search).get(name);
  }

  function formatDateJa(isoString) {
    if (!isoString) return "";
    const date = new Date(isoString);
    if (Number.isNaN(date.getTime())) return isoString;
    const week = ["日", "月", "火", "水", "木", "金", "土"];
    const y = date.getFullYear();
    const m = date.getMonth() + 1;
    const d = date.getDate();
    const w = week[date.getDay()];
    return `${y}年${m}月${d}日（${w}）`;
  }

  function formatShortDate(isoString) {
    if (!isoString) return "";
    const date = new Date(isoString);
    if (Number.isNaN(date.getTime())) return "";
    return `${date.getMonth() + 1}/${date.getDate()}`;
  }

  function computeIssueNumber(meta) {
    if (typeof meta.issueNumber === "number" && meta.issueNumber > 0) {
      return meta.issueNumber;
    }
    const launch = new Date(meta.launchDate || "2026-04-01T00:00:00+09:00");
    const now = new Date(meta.updatedAt || Date.now());
    const diff = Math.floor((now - launch) / (24 * 60 * 60 * 1000));
    return Math.max(1, diff + 1);
  }

  function escapeHtml(text) {
    return String(text)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function tokenize(text) {
    return String(text || "")
      .toLowerCase()
      .split(/[\s　、。．，・！？!?\-_/（）()【】「」『』\u3000]+/)
      .map((t) => t.trim())
      .filter((t) => t.length >= 2);
  }

  /**
   * 関連記事:
   * - 同じジャンルを優先
   * - 見出しキーワードの重なりも加点
   * - 最後に別ジャンルを1本混ぜる
   */
  function findRelatedArticles(current, allArticles, limit) {
    const max = limit || 5;
    const currentTokens = new Set(tokenize(current.title + " " + (current.summary || "")));

    const scored = allArticles
      .filter((a) => a.id !== current.id)
      .map((article) => {
        let score = 0;
        if (article.genreId === current.genreId) score += 10;
        const tokens = tokenize(article.title + " " + (article.summary || ""));
        for (const token of tokens) {
          if (currentTokens.has(token)) score += 2;
        }
        return { article, score, sameGenre: article.genreId === current.genreId };
      })
      .sort((a, b) => b.score - a.score || new Date(b.article.publishedAt) - new Date(a.article.publishedAt));

    const sameGenrePicks = scored.filter((s) => s.sameGenre).slice(0, Math.max(1, max - 1));
    const pickedIds = new Set(sameGenrePicks.map((s) => s.article.id));

    // 別ジャンルだがスコアが付いているもの（なければ新しい別ジャンル）
    let cross = scored.find((s) => !s.sameGenre && s.score > 0 && !pickedIds.has(s.article.id));
    if (!cross) {
      cross = scored.find((s) => !s.sameGenre && !pickedIds.has(s.article.id));
    }

    const result = sameGenrePicks.map((s) => ({
      ...s.article,
      relatedReason: "same-genre",
    }));

    if (cross) {
      result.push({
        ...cross.article,
        relatedReason: "cross-genre",
      });
    }

    // 足りなければスコア順で補充
    for (const item of scored) {
      if (result.length >= max) break;
      if (result.some((r) => r.id === item.article.id)) continue;
      result.push({
        ...item.article,
        relatedReason: item.sameGenre ? "same-genre" : "other",
      });
    }

    return result.slice(0, max);
  }

  /**
   * 一面用: ジャンルが偏らないよう混ぜて並べる
   */
  function buildFrontPageArticles(articles, maxCount) {
    const limit = maxCount || 18;
    const byGenre = new Map();

    for (const article of articles) {
      if (!byGenre.has(article.genreId)) byGenre.set(article.genreId, []);
      byGenre.get(article.genreId).push(article);
    }

    for (const list of byGenre.values()) {
      list.sort((a, b) => new Date(b.publishedAt) - new Date(a.publishedAt));
    }

    const genreIds = Array.from(byGenre.keys()).sort();
    // 日付シードで毎日並びを少し変える（同じ日は安定）
    const daySeed = new Date().toISOString().slice(0, 10);
    let seed = 0;
    for (let i = 0; i < daySeed.length; i += 1) seed += daySeed.charCodeAt(i);
    for (let i = genreIds.length - 1; i > 0; i -= 1) {
      seed = (seed * 1103515245 + 12345) & 0x7fffffff;
      const j = seed % (i + 1);
      [genreIds[i], genreIds[j]] = [genreIds[j], genreIds[i]];
    }

    const picked = [];
    const used = new Set();
    let guard = 0;

    while (picked.length < limit && guard < 500) {
      guard += 1;
      let added = false;
      for (const genreId of genreIds) {
        if (picked.length >= limit) break;
        const list = byGenre.get(genreId) || [];
        const next = list.find((a) => !used.has(a.id));
        if (!next) continue;
        used.add(next.id);
        picked.push(next);
        added = true;
      }
      if (!added) break;
    }

    // サイズ割当（新聞らしい大小混在）
    return picked.map((article, index) => {
      let size = article.size || "medium";
      if (index === 0) size = "hero";
      else if (index === 1 || index === 2) size = "large";
      else if (index % 5 === 0) size = "small";
      else if (!article.size) size = index % 2 === 0 ? "medium" : "small";
      return { ...article, size };
    });
  }

  function setText(id, text) {
    const el = document.getElementById(id);
    if (el) el.textContent = text;
  }

  function renderMasthead(meta) {
    const name = document.getElementById("site-name");
    if (name) name.textContent = meta.siteName || "多角新聞";

    const tagline = document.getElementById("site-tagline");
    if (tagline) tagline.textContent = meta.tagline || "";

    const issue = computeIssueNumber(meta);
    setText("issue-number", `第${issue}号`);
    setText("issue-date", formatDateJa(meta.updatedAt || new Date().toISOString()));
    markSideNav();
  }

  function showStatus(container, message, isError) {
    if (!container) return;
    container.innerHTML = `<div class="status-box${isError ? " status-box--error" : ""}">${escapeHtml(message)}</div>`;
  }

  function markSideNav() {
    const page = document.body.getAttribute("data-page") || "";
    const map = {
      front: "front",
      genres: "genres",
      genre: "genres",
    };
    const active = map[page];
    document.querySelectorAll(".side-rail__btn[data-nav]").forEach((btn) => {
      if (active && btn.getAttribute("data-nav") === active) {
        btn.setAttribute("aria-current", "page");
      } else {
        btn.removeAttribute("aria-current");
      }
    });
  }

  global.Takaku = {
    loadSiteData,
    fetchJson,
    getQueryParam,
    formatDateJa,
    formatShortDate,
    computeIssueNumber,
    escapeHtml,
    findRelatedArticles,
    buildFrontPageArticles,
    renderMasthead,
    showStatus,
    markSideNav,
  };
})(window);
