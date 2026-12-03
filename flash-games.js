export const flashGames = [
  {
    id: "anbani",
    title: "მოლაპარაკე ანბანი",
    tag: "ანბანი და კითხვა",
    blurb: "აირჩიე ასო, მოისმინე მისი ჟღერადობა და ნახე, როგორ იწერება. ნახატები ახალი სიტყვების ამოცნობაში დაგეხმარება.",
    controls: "აირჩიე ღილაკები დაწკაპებით ან შეხებით. თამაშს ხმა სჭირდება.",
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
    tag: "ისტორიული მოგზაურობა",
    blurb: "ეწვიე ძველი კოლხეთის ნავსადგურს. ილუსტრაციები, რუკები და ძველი ნივთები კოლხეთის ისტორიას გაგაცნობს.",
    controls: "გადაადგილდი ეკრანის ღილაკებით ან დაწკაპებით; ვიდეოს ჩატვირთვას შეიძლება რამდენიმე წამი დასჭირდეს.",
    thumb: "art/kolkheti.webp",
    accent: "gold",
    movie: "flash/kolkheti/Game_Files/Mogzauroba KolxeTSi_update29.swf",
    ratio: 770 / 580,
  },
];
