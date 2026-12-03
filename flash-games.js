export const flashGames = [
  {
    id: "anbani",
    title: "მოლაპარაკე ანბანი",
    tag: "The Talking Alphabet",
    blurb: "Choose a Georgian letter to hear its sound, watch how to write it and explore words through pictures.",
    thumb: "art/anbani.webp",
    accent: "coral",
    movie: "flash/anbani/Anbani1701.swf",
    ratio: 550 / 400,
    // Early lesson buttons use working titles for the ბ and გ animations.
    redirects: [
      ["gamocera/Mozravi b.swf", "gamocera/b cera.swf"],
      ["zuzu/Mozraoba g.swf", "gamocera/g cera.swf"],
    ],
  },
  {
    id: "kolkheti",
    title: "მოგზაურობა კოლხეთში",
    tag: "Journey to Colchis",
    blurb: "Explore ancient Colchis through an illustrated port, maps and objects from Georgia’s past.",
    thumb: "art/kolkheti.webp",
    accent: "gold",
    movie: "flash/kolkheti/Game_Files/Mogzauroba KolxeTSi_update29.swf",
    ratio: 770 / 580,
  },
];
