/**
 * このサイトについて ページ
 */
(function () {
  "use strict";

  document.addEventListener("DOMContentLoaded", async function () {
    window.Takaku.markSideNav();
    try {
      const data = await window.Takaku.loadSiteData();
      window.Takaku.renderMasthead(data.meta);
    } catch (error) {
      console.error(error);
    }
  });
})();
