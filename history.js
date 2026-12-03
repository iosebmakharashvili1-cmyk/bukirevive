const manuscript = document.querySelector(".sheet img");
function showSpecimen() {
  document.querySelector(".sheet").hidden = true;
  document.querySelector(".fallback").hidden = false;
  document.querySelector(".folio figcaption").firstChild.textContent = "ასომთავრულის ნიმუში · ხელნაწერის სანახავად გახსენი წყარო ";
}
manuscript.addEventListener("error", showSpecimen);
if (manuscript.complete && !manuscript.naturalWidth) showSpecimen();

const alphabet = [
  "ႠႡႢႣႤႥႦႧႨႩႪႫႬႭႮႯႰႱႲႳႴႵႶႷႸႹႺႻႼႽႾႿჀ",
  "ⴀⴁⴂⴃⴄⴅⴆⴇⴈⴉⴊⴋⴌⴍⴎⴏⴐⴑⴒⴓⴔⴕⴖⴗⴘⴙⴚⴛⴜⴝⴞⴟⴠ",
  "აბგდევზთიკლმნოპჟრსტუფქღყშჩცძწჭხჯჰ",
];
const names = ["ასომთავრული", "ნუსხური", "მხედრული"];
const input = document.querySelector("#sample-word");
const board = document.querySelector("#glyphs");
const hint = document.querySelector("#word-help");
const initialHint = hint.textContent;
const reduced = matchMedia("(prefers-reduced-motion: reduce)");
let writing = Number(document.querySelector('input[name="script"]:checked').value);
let selected = 0;

function paint() {
  for (const [index, button] of [...board.children].entries()) {
    button.setAttribute("aria-pressed", String(index === selected));
    button.setAttribute("aria-label", names[writing] + " — " + button.children[writing].textContent);
    for (const [row, glyph] of [...button.children].entries()) {
      glyph.classList.toggle("inked", row === writing);
    }
  }
  const current = board.children[selected];
  document.querySelector("#type-name").textContent = names[writing];
  document.querySelector("#chosen").textContent = current
    ? [...current.children].map(glyph => glyph.textContent).join(" / ") : "";
}

function buildWord() {
  const letters = [...input.value];
  const valid = letters.length > 0 && letters.every(letter => alphabet[2].includes(letter));
  input.setAttribute("aria-invalid", String(!valid));
  hint.textContent = valid ? initialHint : "ნიმუშის სანახავად ჩაწერე ერთი სიტყვა მხედრულით.";
  if (!valid) {
    board.replaceChildren();
    paint();
    return;
  }
  const buttons = letters.map((letter, i) => {
    const button = document.createElement("button");
    button.type = "button";
    for (const script of alphabet) {
      const glyph = document.createElement("span");
      glyph.textContent = script[alphabet[2].indexOf(letter)];
      glyph.setAttribute("aria-hidden", "true");
      button.append(glyph);
    }
    button.addEventListener("click", () => { selected = i; paint(); bloom(); });
    return button;
  });
  selected = Math.min(selected, letters.length - 1);
  board.replaceChildren(...buttons);
  paint();
}

function bloom() {
  if (reduced.matches || !window.anime) return;
  const leaves = document.querySelectorAll(".sprig i");
  window.anime.remove(leaves);
  window.anime({targets: leaves, scale: [.55, 1], duration: 440,
    delay: window.anime.stagger(45), easing: "easeOutCubic"});
}
input.addEventListener("input", buildWord);
document.querySelector(".script-switch").addEventListener("change", event => {
  writing = Number(event.target.value);
  paint();
  bloom();
});
buildWord();

function enableReadingLine() {
  if (!window.Motion?.scroll || reduced.matches) return;
  const line = document.querySelector(".reading-line");
  window.Motion.scroll(progress => { line.style.transform = 'scaleX(' + progress + ')'; });
}
if (window.Motion) enableReadingLine();
else document.querySelector("#motion-lib").addEventListener("load", enableReadingLine, {once:true});
