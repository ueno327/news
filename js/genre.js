/**
 * ジャンル別ページ
 */
(function () {
  "use strict";

  const {
    loadSiteData,
    getQueryParam,
    formatShortDate,
    formatDateJa,
    escapeHtml,
    renderMasthead,
    showStatus,
    kindBadgeHtml,
  } = window.Takaku;

  function renderIntro(genre) {
    const intro = genre.intro || {};
    const source = intro.source
      ? `<p class="genre-intro__source">出典: <a href="${escapeHtml(intro.source.url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(intro.source.name)}</a>（${escapeHtml(intro.source.license)}）</p>`
      : `<p class="genre-intro__source">このコーナーの文章はサイト独自の解説です。</p>`;

    return `
      <section class="genre-intro" aria-label="まずはここから">
        <p class="genre-intro__eyebrow">まずはここから</p>
        <h2 class="genre-intro__title">${escapeHtml(intro.title || genre.name + "の基礎")}</h2>
        <p class="genre-intro__body">${escapeHtml(intro.body || "")}</p>
        ${source}
      </section>
    `;
  }

  async function init() {
    window.Takaku.markSideNav();
    const introRoot = document.getElementById("genre-intro");
    const listRoot = document.getElementById("genre-articles");
    const titleEl = document.getElementById("genre-title");
    const genreId = getQueryParam("id");

    if (!genreId) {
      showStatus(introRoot, "ジャンルが指定されていません。", true);
      return;
    }

    try {
      const data = await loadSiteData();
      renderMasthead(data.meta);

      const genre = data.genreMap[genreId];
      if (!genre) {
        showStatus(introRoot, "指定のジャンルが見つかりません。", true);
        listRoot.innerHTML = "";
        return;
      }

      document.title = `${genre.name}｜${data.meta.siteName}`;
      if (titleEl) {
        titleEl.innerHTML = `<span class="genre-label" style="color:${escapeHtml(genre.color)}; border-color:${escapeHtml(genre.color)}">${escapeHtml(genre.name)}</span> の記事`;
      }

      introRoot.innerHTML = renderIntro(genre);

      const articles = data.articles.filter((a) => a.genreId === genreId);
      if (!articles.length) {
        showStatus(listRoot, "このジャンルの記事はまだありません。毎朝の更新で増えていきます。", false);
        return;
      }

      listRoot.innerHTML = `
        <ul class="article-list">
          ${articles
            .map(
              (article) => `
            <li>
              <a href="article.html?id=${encodeURIComponent(article.id)}">
                <span>${kindBadgeHtml(article)}${escapeHtml(formatShortDate(article.publishedAt))} ／ ${escapeHtml(article.source || "")}</span>
                <p class="article-list__title">${escapeHtml(article.title)}</p>
              </a>
            </li>
          `
            )
            .join("")}
        </ul>
        <p class="front-note">最終更新: ${escapeHtml(formatDateJa(data.generatedAt))}</p>
      `;
    } catch (error) {
      console.error(error);
      showStatus(introRoot, "ジャンルページの読み込みに失敗しました。", true);
    }
  }

  document.addEventListener("DOMContentLoaded", init);
})();
