const chapterMenu = document.getElementById("chapter-menu");
if (chapterMenu) {
  let opener;
  document.querySelectorAll(".chapter-trigger").forEach(button => {
    button.addEventListener("click", () => {
      opener = button;
      chapterMenu.showModal();
    });
  });
  chapterMenu.addEventListener("click", event => {
    if (event.target.closest("a") || event.target === chapterMenu) chapterMenu.close();
  });
  chapterMenu.addEventListener("close", () => opener?.focus({preventScroll: true}));
}
