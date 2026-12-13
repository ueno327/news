/**
 * 記事詳細ページの描画
 */
(function () {
  "use strict";

  const {
    loadSiteData,
    getQueryParam,
    formatDateJa,
    escapeHtml,
    findRelatedArticles,
    renderMasthead,
    showStatus,
    isKnowledge,
    kindBadgeHtml,
    licenseNoteHtml,
  } = window.Takaku;

  function renderRelated(items, genreMap) {
    if (!items.length) {
      return `<p class="status-box">関連記事はまだありません。</p>`;
    }

    const list = items
      .map((article) => {
        const genre = genreMap[article.genreId];
        const color = genre ? genre.color : "#666";
        const badge =
          article.relatedReason === "cross-genre"
            ? `<div class="related-list__badge">別ジャンルだけど関係ありそう</div>`
            : "";

        return `
          <li>
            <a href="article.html?id=${encodeURIComponent(article.id)}">
              ${badge}
              <span class="genre-label" style="color:${escapeHtml(color)}; border-color:${escapeHtml(color)}">${escapeHtml(genre ? genre.name : article.genreId)}</span>
              <p class="related-list__title">${escapeHtml(article.title)}</p>
            </a>
          </li>
        `;
      })
      .join("");

    return `<ul class="related-list">${list}</ul>`;
  }

  async function init() {
    window.Takaku.markSideNav();
    const root = document.getElementById("article-root");
    const relatedRoot = document.getElementById("related-root");
    const articleId = getQueryParam("id");

    if (!articleId) {
      showStatus(root, "記事が指定されていません。一面に戻って選び直してください。", true);
      return;
    }

    try {
      const data = await loadSiteData();
      renderMasthead(data.meta);

      const article = data.articles.find((a) => a.id === articleId);
      if (!article) {
        showStatus(root, "記事が見つかりません。削除されたか、古いリンクの可能性があります。", true);
        relatedRoot.innerHTML = "";
        return;
      }

      const genre = data.genreMap[article.genreId];
      const color = genre ? genre.color : "#666";
      const knowledge = isKnowledge(article);
      const license = licenseNoteHtml(article);
      document.title = `${article.title}｜${data.meta.siteName}`;

      root.innerHTML = `
        <div class="article-page__kicker">
          <span class="genre-label" style="color:${escapeHtml(color)}; border-color:${escapeHtml(color)}">${escapeHtml(genre ? genre.name : article.genreId)}</span>
          ${kindBadgeHtml(article)}
          <time datetime="${escapeHtml(article.publishedAt)}">${escapeHtml(formatDateJa(article.publishedAt))}</time>
        </div>
        <h1 class="article-page__title">${escapeHtml(article.title)}</h1>
        <aside class="source-box" aria-label="出典">
          <p class="source-box__label">出典</p>
          <p class="source-box__name">${escapeHtml(article.source || "不明")}</p>
          <p class="source-box__url"><a href="${escapeHtml(article.sourceUrl)}" target="_blank" rel="noopener noreferrer">${escapeHtml(article.sourceUrl)}</a></p>
          ${license ? `<p class="source-box__license">${license}</p>` : ""}
        </aside>
        <p class="article-page__summary">${escapeHtml(article.summary || "説明文はありません。")}</p>
        <div class="article-page__actions">
          <a class="button" href="${escapeHtml(article.sourceUrl)}" rel="noopener noreferrer" target="_blank">${knowledge ? "Wikipediaで続きを読む" : "元の記事を読む"}</a>
          <a class="button button--ghost" href="genre.html?id=${encodeURIComponent(article.genreId)}">同じジャンルを見る</a>
        </div>
        <p class="front-note">${
          knowledge
            ? "この「知識」カードはWikipedia記事の冒頭を短く抜粋したものです。正確な内容や最新の情報は元の記事で確かめてください。"
            : "このサイトでは本文全文は掲載していません。詳細は出典元のページで確認してください。"
        }</p>
      `;

      const related = findRelatedArticles(article, data.articles, 5);
      relatedRoot.innerHTML = renderRelated(related, data.genreMap);
    } catch (error) {
      console.error(error);
      showStatus(root, "記事の読み込みに失敗しました。", true);
    }
  }

  document.addEventListener("DOMContentLoaded", init);
})();
