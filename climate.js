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

const intro = document.querySelector(".alphabet-intro");
const motionPreference = matchMedia("(prefers-reduced-motion: reduce)");
if (intro && !location.hash && !motionPreference.matches && window.scrollY < 5) {
  intro.classList.add("is-running");
  const finish = () => intro.remove();
  intro.addEventListener("animationend", event => {
    if (event.target === intro) finish();
  });
  // Readers can navigate, scroll or tab past the introduction immediately.
  for (const type of ["keydown", "pointerdown", "wheel"]) {
    window.addEventListener(type, finish, {once:true, passive:true});
  }
}
const storyParts = document.querySelectorAll(".reading > section, .chapter-ribbon");
if ("IntersectionObserver" in window && storyParts.length) {
  const entrance = new IntersectionObserver(entries => {
    for (const entry of entries) {
      if (!entry.isIntersecting) continue;
      entry.target.classList.add("entered");
      entrance.unobserve(entry.target);
    }
  }, {threshold:0});
  storyParts.forEach(part => entrance.observe(part));
}

document.addEventListener("click", event => {
  const link = event.target.closest('a[href^="#"]');
  if (!link || event.defaultPrevented || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || motionPreference.matches) return;
  const section = document.getElementById(link.hash.slice(1));
  const heading = section?.querySelector("h2");
  if (!heading) return;
  document.querySelector(".chapter-curtain")?.remove();
  const curtain = document.createElement("div");
  curtain.className = "chapter-curtain";
  curtain.setAttribute("aria-hidden", "true");
  curtain.textContent = heading.textContent;
  document.body.append(curtain);
  curtain.addEventListener("animationend", () => curtain.remove(), {once:true});
});
