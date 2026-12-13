/**
 * ジャンル一覧ページ
 */
(function () {
  "use strict";

  const { loadSiteData, escapeHtml, renderMasthead, showStatus, markSideNav } = window.Takaku;

  async function init() {
    markSideNav();
    const root = document.getElementById("genre-grid");
    try {
      const data = await loadSiteData();
      renderMasthead(data.meta);
      document.title = `ジャンル一覧｜${data.meta.siteName}`;

      const counts = {};
      for (const article of data.articles) {
        counts[article.genreId] = (counts[article.genreId] || 0) + 1;
      }

      root.innerHTML = data.genres
        .map((genre) => {
          const count = counts[genre.id] || 0;
          return `
            <a class="genre-tile" href="genre.html?id=${encodeURIComponent(genre.id)}">
              <div class="genre-tile__meta">
                <span class="genre-label" style="color:${escapeHtml(genre.color)}; border-color:${escapeHtml(genre.color)}">GENRE</span>
                <p class="genre-tile__count">${count}本の記事</p>
              </div>
              <p class="genre-tile__name">${escapeHtml(genre.name)}</p>
            </a>
          `;
        })
        .join("");
    } catch (error) {
      console.error(error);
      showStatus(root, "ジャンル一覧の読み込みに失敗しました。", true);
    }
  }

  document.addEventListener("DOMContentLoaded", init);
})();
