(()=>{const r=document.querySelector(".timeline-track");
const upd=()=>{const h=document.documentElement,p=h.scrollTop/Math.max(1,h.scrollHeight-innerHeight);document.querySelector(".timeline-rail")?.style.setProperty("--p",p.toFixed(3))};
addEventListener("scroll",upd,{passive:true});upd();
const io=new IntersectionObserver(es=>es.forEach(e=>e.isIntersecting&&(e.target.classList.add("in"),io.unobserve(e.target))),{threshold:.15});
document.querySelectorAll(".chapter .copy,.chapter .date,.studio>*,.quiz>*,.card").forEach(el=>{el.setAttribute("data-reveal","");io.observe(el)})})();
