/**
 * このサイトについて ページ
 */
(function () {
  "use strict";

  const STATUS_LABEL = { confirmed: "使用中", rejected: "使わない（規約上不可）", unconfirmed: "未確認" };

  function renderSources(feedsData) {
    const root = document.getElementById("source-list");
    if (!root) return;
    const esc = window.Takaku.escapeHtml;
    const rows = (feedsData.feeds || []).map((feed) => {
      const status = feed.status === "confirmed" && !feed.enabled ? "使わない（取得不可）" : STATUS_LABEL[feed.status] || feed.status;
      const terms = feed.termsUrl
        ? ` <a href="${esc(feed.termsUrl)}" target="_blank" rel="noopener noreferrer">規約</a>`
        : "";
      return `<li><strong>${esc(feed.name)}</strong> — ${esc(status)}${terms}<br><span>${esc(feed.license || feed.notes || "")}${feed.license && feed.notes ? "／" + esc(feed.notes) : ""}</span></li>`;
    });
    root.innerHTML = `<ul class="source-list">${rows.join("")}</ul>`;
  }

  document.addEventListener("DOMContentLoaded", async function () {
    window.Takaku.markSideNav();
    try {
      const data = await window.Takaku.loadSiteData();
      window.Takaku.renderMasthead(data.meta);
      renderSources(await window.Takaku.fetchJson("data/feeds.json"));
    } catch (error) {
      console.error(error);
    }
  });
})();
