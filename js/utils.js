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

    // ニュースがあるジャンルはニュースを先に、なければ「知識」カードを出す
    for (const list of byGenre.values()) {
      list.sort(
        (a, b) =>
          (a.kind === "knowledge") - (b.kind === "knowledge") ||
          new Date(b.publishedAt) - new Date(a.publishedAt)
      );
    }

    const genreIds = Array.from(byGenre.keys()).sort();
    // 日付ごとのしっかりしたシードで毎日違う配置にする（同じ日は安定）
    const daySeed = new Date().toISOString().slice(0, 10);
    let seed = 2166136261;
    for (let i = 0; i < daySeed.length; i += 1) {
      seed ^= daySeed.charCodeAt(i);
      seed = Math.imul(seed, 16777619);
    }
    function nextRand() {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed / 4294967296;
    }

    for (let i = genreIds.length - 1; i > 0; i -= 1) {
      const j = Math.floor(nextRand() * (i + 1));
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

    // 縦長・横長・大・小を混ぜたパズル用サイズプール（下まで揃わない）
    const basePool = [
      "tall-slim",
      "hero",
      "small",
      "compact",
      "tall",
      "wide",
      "small",
      "large",
      "medium",
      "tall-slim",
      "compact",
      "wide",
      "small",
      "large",
      "medium",
      "tall",
      "compact",
      "medium",
    ];

    const sizePool = [];
    while (sizePool.length < picked.length) {
      const chunk = basePool.slice();
      for (let i = chunk.length - 1; i > 0; i -= 1) {
        const j = Math.floor(nextRand() * (i + 1));
        [chunk[i], chunk[j]] = [chunk[j], chunk[i]];
      }
      sizePool.push(...chunk);
    }

    // 先頭が特大固定（左ばかり大きい）にならないよう調整
    if (sizePool[0] === "hero" || sizePool[0] === "wide") {
      const swapIdx = sizePool.findIndex((s, idx) => idx > 0 && (s === "tall-slim" || s === "small" || s === "compact"));
      if (swapIdx > 0) {
        [sizePool[0], sizePool[swapIdx]] = [sizePool[swapIdx], sizePool[0]];
      }
    }

    // 同じサイズ（特に同じ幅の小カード）が連続しないように軽く入れ替え
    for (let i = 1; i < picked.length; i += 1) {
      if (sizePool[i] === sizePool[i - 1]) {
        for (let k = i + 1; k < picked.length; k += 1) {
          if (sizePool[k] !== sizePool[i - 1] && sizePool[k] !== sizePool[i + 1]) {
            [sizePool[i], sizePool[k]] = [sizePool[k], sizePool[i]];
            break;
          }
        }
      }
    }

    // 高さは細かい行単位（CSS の grid-auto-rows）で毎回ばらつかせ、段の境目を揃えない
    const ROW_RANGE = {
      hero: [10, 14],
      large: [9, 13],
      tall: [10, 15],
      "tall-slim": [9, 14],
      wide: [5, 8],
      medium: [5, 9],
      compact: [6, 9],
      small: [5, 8],
    };
    let prevRows = 0;
    return picked.map((article, index) => {
      const size = sizePool[index];
      const [min, max] = ROW_RANGE[size] || [6, 9];
      let rows = min + Math.floor(nextRand() * (max - min + 1));
      // 長い見出しが切れないよう、見出しの長さ（半角は0.5文字換算）に応じて高さを足す
      const titleWeight = Array.from(article.title || "").reduce((n, ch) => n + (ch.charCodeAt(0) < 128 ? 0.5 : 1), 0);
      rows += titleWeight > 60 ? 4 : titleWeight > 42 ? 3 : titleWeight > 28 ? 1 : 0;
      if (rows === prevRows) rows = rows < max ? rows + 1 : rows - 1;
      prevRows = rows;
      return { ...article, size, rows };
    });
  }

  function setText(id, text) {
    const el = document.getElementById(id);
    if (el) el.textContent = text;
  }

  function renderMasthead(meta) {
    const issue = computeIssueNumber(meta);
    setText("issue-number", `第${issue}号`);
    setText("issue-date", formatDateJa(meta.updatedAt || new Date().toISOString()));
    markSideNav();
  }

  function isKnowledge(article) {
    return article.kind === "knowledge";
  }

  function kindBadgeHtml(article) {
    return isKnowledge(article) ? `<span class="kind-badge">知識</span>` : "";
  }

  function licenseNoteHtml(article) {
    if (isKnowledge(article)) {
      return `${escapeHtml(article.attribution || "Wikipedia日本語版より一部抜粋")}。ライセンス：<a href="${escapeHtml(article.licenseUrl)}" target="_blank" rel="noopener noreferrer">${escapeHtml(article.license)}</a>`;
    }
    if (!article.license) return "";
    const terms = article.termsUrl
      ? `（<a href="${escapeHtml(article.termsUrl)}" target="_blank" rel="noopener noreferrer">利用条件</a>）`
      : "";
    return `${escapeHtml(article.license)}${terms}`;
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
    isKnowledge,
    kindBadgeHtml,
    licenseNoteHtml,
  };
})(window);
