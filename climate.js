(()=>{const bar=document.createElement("div");bar.className="year-scale";bar.setAttribute("aria-hidden","true");bar.innerHTML="<span>1800</span><span>2020</span>";document.body.append(bar);
const upd=()=>{const h=document.documentElement;bar.style.setProperty("--p",(h.scrollTop/Math.max(1,h.scrollHeight-innerHeight)).toFixed(3))};
addEventListener("scroll",upd,{passive:true});upd();
const io=new IntersectionObserver(es=>es.forEach(e=>{if(e.isIntersecting){e.target.classList.add("in");io.unobserve(e.target)}}),{threshold:.12});
document.querySelectorAll(".chapter .copy,.chapter .date,.studio>*,.quiz>*").forEach(el=>{el.setAttribute("data-reveal","");io.observe(el)})})();
