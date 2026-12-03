// Only the history document includes this controller.
(() => {
  const button = document.getElementById("history-sound");
  if (!button) return;
  const host = document.createElement("div");
  host.id = "history-player";
  document.querySelector(".sound-film").append(host);
  let player;
  let ready = false;
  let pausedByReader = false;
  try { pausedByReader = sessionStorage.getItem("history-muted") === "yes"; } catch {}
  function sync(playing) {
    button.dataset.playing = String(playing);
    const label = playing ? "მუსიკის დაპაუზება" : "მუსიკის ჩართვა";
    button.setAttribute("aria-label", label);
    button.title = label;
  }
  function unavailable() {
    button.disabled = true;
    button.title = "მუსიკა მიუწვდომელია";
    button.setAttribute("aria-label", button.title);
  }
  button.addEventListener("click", () => {
    if (!ready) return;
    pausedByReader = [YT.PlayerState.PLAYING, YT.PlayerState.BUFFERING].includes(player.getPlayerState());
    if (pausedByReader) player.pauseVideo();
    else player.playVideo();
    try { sessionStorage.setItem("history-muted", pausedByReader ? "yes" : "no"); } catch {}
  });
  window.onYouTubeIframeAPIReady = () => {
    const videoId = "T_8De-wAeNw";
    player = new YT.Player(host, {
      width: 200, height: 200, videoId,
      playerVars: { controls: 0, playsinline: 1, loop: 1, playlist: videoId, origin: location.origin },
      events: {
        onReady: () => {
          ready = true;
          const frame = player.getIframe();
          frame.title = "Georgian Music — Panduri Chill";
          frame.tabIndex = -1;
          frame.setAttribute("aria-hidden", "true");
          button.disabled = false;
          if (!pausedByReader && !document.hidden) player.playVideo();
        },
        onStateChange: event => sync(event.data === YT.PlayerState.PLAYING || event.data === YT.PlayerState.BUFFERING),
        onAutoplayBlocked: () => sync(false),
        onError: unavailable
      }
    });
  };
  window.addEventListener("pagehide", () => { if (ready) player.pauseVideo(); });
  const api = document.createElement("script");
  api.src = "https://www.youtube.com/iframe_api";
  api.onerror = unavailable;
  document.head.append(api);
})();
