/**
 * 一面（トップページ）の描画
 */
(function () {
  "use strict";

  const { loadSiteData, buildFrontPageArticles, formatShortDate, escapeHtml, renderMasthead, showStatus, markSideNav } =
    window.Takaku;

  function renderCard(article, genre) {
    const genreName = genre ? genre.name : article.genreId;
    const color = genre ? genre.color : "#666";
    const size = article.size || "medium";

    return `
      <a class="article-card article-card--${escapeHtml(size)}" href="article.html?id=${encodeURIComponent(article.id)}">
        <div class="article-card__body">
          <div class="article-card__meta">
            <span class="genre-label" style="color:${escapeHtml(color)}; border-color:${escapeHtml(color)}">${escapeHtml(genreName)}</span>
            <span>${escapeHtml(formatShortDate(article.publishedAt))}</span>
            <span>${escapeHtml(article.source || "")}</span>
          </div>
          <p class="article-card__summary">${escapeHtml(article.summary || "")}</p>
        </div>
        <h2 class="article-card__title">${escapeHtml(article.title)}</h2>
      </a>
    `;
  }

  async function init() {
    markSideNav();
    const grid = document.getElementById("front-grid");
    try {
      const data = await loadSiteData();
      renderMasthead(data.meta);

      const frontArticles = buildFrontPageArticles(data.articles, 18);
      if (!frontArticles.length) {
        showStatus(grid, "いま表示できる記事がありません。", false);
        return;
      }

      grid.innerHTML = frontArticles
        .map((article) => renderCard(article, data.genreMap[article.genreId]))
        .join("");
    } catch (error) {
      console.error(error);
      showStatus(grid, "一面の読み込みに失敗しました。しばらくしてから再度お試しください。", true);
    }
  }

  document.addEventListener("DOMContentLoaded", init);
})();
