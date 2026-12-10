(function () {
  "use strict";

  var API = (window.NEBULA_API_BASE || window.location.origin).replace(/\/$/, "");
  var root;
  var state = {
    view: "home", catalog: null, movie: null, movieId: 0, sources: null,
    sourcesNote: "", modal: "", token: "", title: "", playing: false,
    pickerPosition: 0, genreId: 0, speed: 1, retrySource: null, retryPosition: 0,
    controlsVisible: true, buffering: true, current: 0, duration: 0,
    resumeAt: 0, lastSave: 0, ended: false, error: "", searchQuery: "",
    loading: false, pinError: "", pinRequired: false
  };
  var hideTimer = null;
  var progressTimer = null;
  var currentVideo = null;
  var lastBackAt = 0;

  function request(method, path, body, done) {
    var xhr = new XMLHttpRequest();
    var settled = false;
    function finish(status, data) {
      if (settled) return;
      settled = true;
      done(status, data);
    }
    xhr.open(method, API + path, true);
    xhr.withCredentials = true;
    xhr.timeout = 55000;
    xhr.setRequestHeader("Accept", "application/json");
    if (body !== null && body !== undefined) xhr.setRequestHeader("Content-Type", "application/json");
    xhr.onreadystatechange = function () {
      if (xhr.readyState !== 4) return;
      var data = {};
      try { data = xhr.responseText ? JSON.parse(xhr.responseText) : {}; } catch (e) {}
      finish(xhr.status, data);
    };
    xhr.onerror = function () { finish(0, { error: "Network error. Check the TV's internet connection, then retry." }); };
    xhr.ontimeout = function () { finish(0, { error: "The server took too long to respond. The Telegram connection may be recovering; please retry." }); };
    xhr.send(body === null || body === undefined ? null : JSON.stringify(body));
  }

  function esc(value) {
    return String(value === null || value === undefined ? "" : value)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  }
  function imageUrl(value) {
    var v = String(value || "");
    return /^https:\/\//i.test(v) ? esc(v) : "";
  }
  function clock(value) {
    var n = Math.max(0, Math.floor(Number(value) || 0));
    var h = Math.floor(n / 3600), m = Math.floor((n % 3600) / 60), s = n % 60;
    if (h) return h + ":" + (m < 10 ? "0" : "") + m + ":" + (s < 10 ? "0" : "") + s;
    return m + ":" + (s < 10 ? "0" : "") + s;
  }
  function bytes(value) {
    var n = Number(value) || 0;
    if (n >= 1073741824) return (n / 1073741824).toFixed(1) + " GB";
    if (n >= 1048576) return (n / 1048576).toFixed(0) + " MB";
    if (n >= 1024) return (n / 1024).toFixed(0) + " KB";
    return n + " B";
  }
  function rating(movie) {
    if (movie.rating === null || movie.rating === undefined) return "";
    return '<span class="rating">★ ' + esc(Number(movie.rating).toFixed(1)) + '</span>';
  }
  function getResumeList() {
    var list = [];
    try {
      var ids = JSON.parse(localStorage.getItem("nebula-tv-resume-index") || "[]");
      var i, item;
      for (i = 0; i < ids.length; i += 1) {
        item = JSON.parse(localStorage.getItem("nebula-tv-resume-" + ids[i]) || "null");
        if (item && item.duration > 30 && item.position / item.duration < 0.97) list.push(item);
      }
    } catch (e) {}
    return list;
  }
  function saveResume() {
    if (!currentVideo || !currentVideo.duration || !isFinite(currentVideo.duration)) return;
    var entry = {
      movieId: state.movieId, title: state.title,
      position: currentVideo.currentTime, duration: currentVideo.duration,
      updatedAt: new Date().getTime()
    };
    try {
      localStorage.setItem("nebula-tv-resume-" + state.movieId, JSON.stringify(entry));
      var ids = JSON.parse(localStorage.getItem("nebula-tv-resume-index") || "[]");
      ids = [state.movieId].concat(ids.filter(function (id) { return id !== state.movieId; })).slice(0, 30);
      localStorage.setItem("nebula-tv-resume-index", JSON.stringify(ids));
    } catch (e) {}
    state.lastSave = new Date().getTime();
  }
  function clearResume(id) {
    try {
      localStorage.removeItem("nebula-tv-resume-" + id);
      var ids = JSON.parse(localStorage.getItem("nebula-tv-resume-index") || "[]");
      localStorage.setItem("nebula-tv-resume-index", JSON.stringify(ids.filter(function (x) { return x !== id; })));
    } catch (e) {}
  }

  function button(action, label, cls, extra) {
    return '<button type="button" class="tv-btn ' + (cls || "") + '" data-action="' + esc(action) + '" ' + (extra || "") + '>' + label + '</button>';
  }
  function movieCard(movie, cls) {
    var src = imageUrl(movie.backdrop || movie.poster);
    return '<button type="button" class="movie-card" data-action="open-movie" data-id="' + esc(movie.id) + '">' +
      '<div class="movie-art">' + (src ? '<img src="' + src + '" alt="" loading="lazy">' : '') + '</div>' +
      '<div class="movie-info"><div class="movie-title">' + esc(movie.title) + '</div>' +
      '<div class="movie-meta">' + esc(movie.year || "Movie") + (movie.rating != null ? "  ·  ★ " + esc(Number(movie.rating).toFixed(1)) : "") + '</div></div></button>';
  }
  function shelf(title, items) {
    if (!items || !items.length) return "";
    var html = '<section class="shelf"><h2 class="shelf-title">' + esc(title) + '</h2><div class="shelf-track">';
    var i;
    for (i = 0; i < items.length; i += 1) html += movieCard(items[i]);
    return html + '</div></section>';
  }
  function header(active) {
    return '<header class="topbar"><div class="logo">NEBULA<em>•</em></div><nav class="nav">' +
      '<button type="button" data-action="home" class="' + (active === "home" ? "active" : "") + '">Home</button>' +
      '<button type="button" data-action="search-view" class="' + (active === "search" ? "active" : "") + '">Search</button>' +
      '</nav><div class="top-status">YOUR PERSONAL CINEMA</div></header>';
  }
  function renderHome() {
    var data = state.catalog || {};
    var hero = data.hero && data.hero.length ? data.hero[0] : (data.rows && data.rows[0] && data.rows[0].items[0]);
    var html = header("home");
    if (hero) {
      var bg = imageUrl(hero.backdrop || hero.poster);
      html += '<section class="hero" style="' + (bg ? "background-image:url('" + bg + "');" : "") + '">' +
        '<div class="hero-content"><div class="eyebrow">FEATURED FOR YOU</div><h1>' + esc(hero.title) + '</h1>' +
        '<div class="meta">' + rating(hero) + esc(hero.year || "Movie") + ' &nbsp; • &nbsp; NEBULA PICKS</div>' +
        '<p class="overview">' + esc(hero.overview || "Discover your next favourite movie.") + '</p>' +
        '<div class="hero-actions">' + button("open-movie", "▶ &nbsp; Explore movie", "primary", 'data-id="' + esc(hero.id) + '"') +
        button("search-view", "⌕ &nbsp; Search") + '</div></div></section>';
    } else {
      html += '<div class="empty-state">Your movie library is ready when sources are configured.</div>';
    }
    html += '<div class="content-area">';
    var resume = getResumeList(), i;
    if (resume.length) {
      var resumes = [];
      for (i = 0; i < resume.length; i += 1) {
        resumes.push({ id: resume[i].movieId, title: resume[i].title, year: "Resume · " + clock(resume[i].position), rating: null, backdrop: null, poster: null });
      }
      html += shelf("Continue Watching", resumes);
    }
    if (data.rows) for (i = 0; i < data.rows.length; i += 1) html += shelf(data.rows[i].title, data.rows[i].items);
    if (data.genres && data.genres.length) {
      html += '<section class="shelf"><h2 class="shelf-title">Browse by Genre</h2><div class="shelf-track">';
      for (i = 0; i < data.genres.length; i += 1) {
        html += '<button class="tv-btn" data-action="genre" data-id="' + esc(data.genres[i].id) + '">' + esc(data.genres[i].name) + '</button> ';
      }
      html += '</div></section>';
    }
    html += '</div>';
    root.innerHTML = html;
    focusFirst();
  }
  function renderSearch() {
    root.innerHTML = header("search") +
      '<div class="section-heading">Find something to watch</div>' +
      '<form id="tv-search-form" class="search-bar"><input id="tv-search-input" type="text" placeholder="Search movies and shows…" value="' + esc(state.searchQuery) + '" autocomplete="off">' +
      '<button class="tv-btn primary" type="submit">Search</button></form>' +
      '<div id="tv-search-results"><div class="empty-state">Search your movie library by title.</div></div>';
    focusFirst();
    var input = document.getElementById("tv-search-input");
    if (input) input.focus();
  }
  function openGenre(id) {
    state.view = "search"; state.genreId = id;
    root.innerHTML = header("search") + '<div class="section-heading">Browse by genre</div><div id="tv-search-results"><div class="empty-state">Loading titles…</div></div>';
    request("GET", "/api/catalog/genre/" + encodeURIComponent(String(id)) + "?page=1", null, function (status, data) {
      if (state.view !== "search" || state.genreId !== id) return;
      var items = data.items || [], html = '<div class="grid">', i;
      for (i = 0; i < items.length; i += 1) html += movieCard(items[i]);
      html += '</div>';
      if (status !== 200 || !items.length) html = '<div class="empty-state">' + esc(data.error || "No titles found in this genre.") + '</div>';
      var box = document.getElementById("tv-search-results");
      if (box) box.innerHTML = html;
      focusFirst();
    });
  }

  function doSearch(query) {
    state.searchQuery = query;
    var box = document.getElementById("tv-search-results");
    if (box) box.innerHTML = '<div class="empty-state">Searching…</div>';
    request("GET", "/api/search?q=" + encodeURIComponent(query), null, function (status, data) {
      if (!box || state.view !== "search") return;
      if (status !== 200) { box.innerHTML = '<div class="notice error">' + esc(data.error || "Search failed.") + '</div>'; return; }
      var items = data.items || [], html = '<div class="grid">';
      var i;
      for (i = 0; i < items.length; i += 1) html += movieCard(items[i]);
      html += '</div>';
      if (!items.length) html = '<div class="empty-state">No matching titles found. Try another search.</div>';
      box.innerHTML = html;
      focusFirst();
    });
  }
  function renderDetail() {
    var m = state.movie;
    if (!m) { root.innerHTML = header("") + '<div class="empty-state">Loading movie details…</div>'; return; }
    var bg = imageUrl(m.backdrop || m.poster), poster = imageUrl(m.poster || m.backdrop);
    root.innerHTML = header("") + '<section class="detail">' +
      '<div class="detail-backdrop" style="' + (bg ? "background-image:url('" + bg + "');" : "") + '"></div><div class="detail-shade"></div>' +
      '<div class="detail-inner">' + (poster ? '<img class="detail-poster" src="' + poster + '" alt="">' : '<div class="detail-poster"></div>') +
      '<div class="detail-copy"><div class="eyebrow">MOVIE DETAILS</div><h1>' + esc(m.title) + '</h1>' +
      '<div class="meta">' + rating(m) + esc(m.year || "") + (m.runtime ? ' &nbsp; · &nbsp; ' + esc(m.runtime) + ' min' : "") + '</div>' +
      '<p class="overview">' + esc(m.overview || "") + '</p><div class="detail-actions">' +
      button("find-sources", "▶ &nbsp; Play", "primary") + button("find-sources", "Choose quality") +
      button("home", "Back to browse") + '</div><div class="detail-note">' + esc(state.sourcesNote || "Select Play to find available files from your Telegram sources.") + '</div></div></div></section>' +
      (m.similar && m.similar.length ? shelf("More Like This", m.similar) : "");
    focusFirst();
  }
  function openMovie(id) {
    state.view = "detail"; state.movieId = Number(id); state.movie = null; state.sourcesNote = "";
    renderDetail();
    request("GET", "/api/movie/" + encodeURIComponent(String(id)), null, function (status, data) {
      if (state.view !== "detail" || state.movieId !== Number(id)) return;
      if (status !== 200) { root.innerHTML = header("") + '<div class="notice error">' + esc(data.error || "Could not load this title.") + '</div>' + button("home", "Back home"); return; }
      state.movie = data; renderDetail();
    });
  }
  function openSources() {
    if (!state.movie) return;
    state.pickerPosition = state.view === "player" && currentVideo ? currentVideo.currentTime : 0;
    if (state.view !== "player") {
      try {
        var resumeItem = JSON.parse(localStorage.getItem("nebula-tv-resume-" + state.movie.id) || "null");
        if (resumeItem && resumeItem.position > 20) state.pickerPosition = resumeItem.position;
      } catch (e) {}
    }
    state.modal = "sources"; state.sources = null; state.sourcesNote = "";
    renderModal();
    request("GET", "/api/sources?movieId=" + encodeURIComponent(String(state.movie.id)) +
      "&title=" + encodeURIComponent(state.movie.title) +
      (state.movie.year ? "&year=" + encodeURIComponent(String(state.movie.year)) : ""), null,
      function (status, data) {
        if (state.modal !== "sources") return;
        state.sources = status === 200 && data.sources ? data.sources : [];
        state.sourcesNote = data.note || data.error || "";
        renderModal();
      });
  }
  function renderModal() {
    if (state.modal !== "sources") return;
    var list = state.sources, html = '<div class="modal"><div class="modal-panel"><h2>Choose your source</h2>' +
      '<p class="modal-caption">Choose a file to start playback. Quality and size are shown for each result.</p>';
    if (state.loading) {
      html += '<div class="notice">Connecting to Telegram and requesting the selected file…</div>';
    } else {
      if (state.sourcesNote) html += '<div class="notice error">' + esc(state.sourcesNote) + '</div>';
      if (list === null) html += '<div class="empty-state">Searching Telegram sources…</div>';
      else if (!list.length && !state.sourcesNote) html += '<div class="notice">No playable files found.</div>';
    }
    if (!state.loading && list && list.length) {
      var i, s;
      for (i = 0; i < list.length; i += 1) {
        s = list[i];
        html += '<button class="source-item" data-action="select-source" data-index="' + i + '">' +
          '<div class="source-name">' + esc(s.quality || "Video") + (s.codec ? " · " + esc(s.codec) : "") + '</div>' +
          '<div class="source-meta">' + esc(s.fileName || s.label || "Telegram file") + ' &nbsp; · &nbsp; ' + esc(bytes(s.sizeBytes)) +
          (s.channel ? ' &nbsp; · &nbsp; @' + esc(s.channel) : "") + '</div></button>';
      }
    }
    if (state.retrySource && !state.loading) {
      html += '<div style="margin-top:12px">' + button("retry-source", "↻ &nbsp; Retry Telegram request", "primary") + '</div>';
    } else if (list && !list.length && !state.loading) {
      html += '<div style="margin-top:12px">' + button("retry-source-search", "↻ &nbsp; Retry source search", "primary") + '</div>';
    }
    html += '<div style="margin-top:16px">' + button("close-modal", "Close") + '</div></div></div>';
    var old = document.getElementById("tv-modal");
    if (old) old.parentNode.removeChild(old);
    var el = document.createElement("div"); el.id = "tv-modal"; el.innerHTML = html; root.appendChild(el);
    focusFirst();
  }
  function chooseSource(source, position) {
    if (!source) return;
    if (source.kind === "bot-result") {
      state.loading = true;
      state.retrySource = source;
      state.retryPosition = Number(position) || 0;
      renderModal();
      request("POST", "/api/telegram/select", { token: source.token }, function (status, data) {
        state.loading = false;
        if (status !== 200 || !data.source) {
          state.sourcesNote = data.error || "Telegram did not return a playable file.";
          renderModal();
          return;
        }
        state.retrySource = null;
        beginPlayback(data.source, position);
      });
      return;
    }
    beginPlayback(source, position);
  }
  function beginPlayback(source, position) {
    state.modal = ""; state.token = source.token; state.view = "player"; state.current = 0;
    state.duration = 0; state.resumeAt = Number(position) || 0; state.error = ""; state.ended = false;
    state.title = state.movie ? state.movie.title : source.fileName;
    state.buffering = true; state.controlsVisible = true;
    renderPlayer();
  }
  function renderPlayer() {
    root.innerHTML = '<section class="player-screen">' +
      '<video id="tv-video" class="player-video" src="' + API + '/api/stream/' + encodeURIComponent(state.token) + '" preload="metadata" playsinline></video>' +
      '<div class="player-top"><div class="player-title">' + esc(state.title) + '</div><div class="player-subtitle" id="tv-player-status">Preparing video…</div></div>' +
      '<div class="buffering" id="tv-buffer"></div><div class="player-prompt" id="tv-player-prompt">' + button("resume-play", "▶ &nbsp; Start playback", "primary") + '</div>' +
      '<div class="player-bottom" id="tv-player-controls"><div class="seek-line"><div class="seek-fill" id="tv-seek-fill"></div><button class="seek-hit" data-action="seek-bar" aria-label="Seek"></button></div>' +
      '<div class="player-times" id="tv-player-times">0:00 &nbsp; / &nbsp; --:--</div><div class="player-controls-row">' +
      button("seek-back", "−10s", "seek-control") + button("toggle-play", "PAUSE", "play", 'aria-label="Pause playback" title="Pause playback"') + button("seek-forward", "+10s", "seek-control") + button("speed", "1×") +
      button("audio", "Audio", "", 'id="tv-audio-button" style="display:none"') +
      button("subtitles", "Subtitles", "", 'id="tv-sub-button" style="display:none"') +
      button("player-sources", "Sources") + button("exit-player", "Exit") +
      '</div></div><div id="tv-player-modal"></div></section>';
    currentVideo = document.getElementById("tv-video");
    bindVideo();
    showControls();
    focusFirst();
  }
  function bindVideo() {
    var v = currentVideo;
    if (!v) return;
    v.addEventListener("loadedmetadata", function () {
      state.duration = v.duration || 0;
      if (state.resumeAt > 20 && state.duration > state.resumeAt + 10) {
        try { v.currentTime = state.resumeAt; } catch (e) {}
      }
      updateTime();
    });
    v.addEventListener("playing", function () {
      state.playing = true; state.buffering = false;
      showBuffer(false); showPrompt(false);
      text("tv-player-status", "Now playing");
      updatePlayButton();
      var playControl = document.querySelector('[data-action="toggle-play"]');
      if (playControl && document.activeElement && document.activeElement.id === "") playControl.focus();
    });
    v.addEventListener("pause", function () { state.playing = false; updatePlayButton(); });
    v.addEventListener("waiting", function () { state.buffering = true; showBuffer(true); });
    v.addEventListener("canplay", function () { state.buffering = false; showBuffer(false); });
    v.addEventListener("timeupdate", function () {
      state.current = v.currentTime || 0; state.duration = v.duration || state.duration;
      updateTime();
      if (new Date().getTime() - state.lastSave > 5000) saveResume();
    });
    v.addEventListener("ended", function () {
      var remaining = v.duration - v.currentTime;
      var completionMargin = Math.max(3, Math.min(8, (v.duration || 0) * 0.01));
      var reachedRealEnd = isFinite(v.duration) && v.duration > 0 && remaining <= completionMargin;
      state.playing = false;
      if (!reachedRealEnd) {
        state.ended = false;
        state.resumeAt = Math.max(0, v.currentTime || state.current);
        state.error = "The stream stopped before the full video arrived. Your position is saved. Retry playback or choose another source.";
        saveResume();
        showBuffer(false);
        text("tv-player-status", state.error);
        showPrompt(true);
        updatePlayButton();
        return;
      }
      state.ended = true;
      clearResume(state.movieId);
      text("tv-player-status", "Playback finished");
      showPrompt(true, "↻ &nbsp; Watch again");
      updatePlayButton();
    });
    v.addEventListener("error", function () {
      state.buffering = false;
      var err = v.error;
      var message = "This TV could not decode this file. Try another source or an MP4 with H.264 video and AAC audio.";
      if (err && err.code === 2) message = "A network error interrupted playback. Check the connection and try again.";
      if (err && err.code === 3) message = "The TV could not decode this video or audio format. Try another source.";
      state.error = message;
      state.ended = false;
      state.playing = false;
      state.resumeAt = Math.max(0, v.currentTime || state.current);
      if (state.resumeAt > 5) saveResume();
      showBuffer(false); text("tv-player-status", message); updatePlayButton(); showControls(); showPrompt(true);
    });
    try { var result = v.play(); if (result && result.catch) result.catch(function () { showPrompt(true); }); }
    catch (e) { showPrompt(true); }
    setTimeout(refreshTracks, 700);
    if (progressTimer) clearInterval(progressTimer);
    progressTimer = setInterval(refreshTracks, 2500);
  }
  function text(id, value) { var el = document.getElementById(id); if (el) el.textContent = value; }
  function showBuffer(show) { var el = document.getElementById("tv-buffer"); if (el) el.style.display = show ? "block" : "none"; }
  function showPrompt(show, label) {
    var el = document.getElementById("tv-player-prompt");
    if (!el) return;
    el.style.display = show ? "block" : "none";
    if (!show) return;
    if (state.error) {
      el.innerHTML = button("retry-playback", "↻ &nbsp; Retry playback", "primary") +
        button("player-sources", "Choose another source") +
        button("exit-player", "Back to details");
      return;
    }
    el.innerHTML = button(state.ended ? "resume-play" : "resume-play", label || (state.ended ? "↻ &nbsp; Watch again" : "▶ &nbsp; Start playback"), "primary");
  }
  function updatePlayButton() { var el = document.querySelector(\'[data-action="toggle-play"]\'); if (el) { var label = state.playing ? "PAUSE" : "PLAY"; el.textContent = label; el.setAttribute("aria-label", state.playing ? "Pause playback" : "Play playback"); el.setAttribute("title", state.playing ? "Pause playback" : "Play playback"); } }
  function updateTime() {
    var fill = document.getElementById("tv-seek-fill");
    if (fill) fill.style.width = (state.duration > 0 ? Math.min(100, state.current / state.duration * 100) : 0) + "%";
    text("tv-player-times", clock(state.current) + "  /  " + (state.duration ? clock(state.duration) : "--:--"));
  }
  function refreshTracks() {
    if (!currentVideo || state.view !== "player") return;
    var a = currentVideo.audioTracks, t = currentVideo.textTracks;
    var audioButton = document.getElementById("tv-audio-button");
    var subButton = document.getElementById("tv-sub-button");
    if (audioButton) audioButton.style.display = a && a.length > 1 ? "inline-block" : "none";
    if (subButton) {
      var count = 0, i;
      if (t) for (i = 0; i < t.length; i += 1) if (t[i].kind === "subtitles" || t[i].kind === "captions") count += 1;
      subButton.style.display = count ? "inline-block" : "none";
    }
  }
  function showControls() {
    state.controlsVisible = true;
    var el = document.getElementById("tv-player-controls");
    if (el) el.className = "player-bottom";
    if (hideTimer) clearTimeout(hideTimer);
    hideTimer = setTimeout(function () {
      if (state.playing && !state.modal) {
        state.controlsVisible = false;
        var controls = document.getElementById("tv-player-controls");
        if (controls) controls.className = "player-bottom controls-hidden";
        var active = document.activeElement;
        if (active && active.blur) active.blur();
      }
    }, 5500);
  }
  function seek(delta) {
    var v = currentVideo, target, range, i, found = false;
    if (!v) return;
    target = Math.max(0, (isFinite(v.currentTime) ? v.currentTime : state.current) + delta);
    if (isFinite(v.duration) && v.duration > 0) {
      target = Math.min(Math.max(0, v.duration - 0.25), target);
    } else if (v.seekable && v.seekable.length) {
      for (i = 0; i < v.seekable.length; i += 1) {
        range = v.seekable;
        if (target >= range.start(i) - 0.5 && target <= range.end(i)) {
          target = Math.max(range.start(i), Math.min(range.end(i) - 0.25, target));
          found = true;
          break;
        }
      }
      if (!found) {
        range = v.seekable;
        target = delta < 0 ? range.start(0) : range.end(range.length - 1) - 0.25;
      }
    } else {
      text("tv-player-status", "Seeking is not available for this stream yet.");
      showControls();
      return;
    }
    try {
      /* currentTime gives precise 10-second steps and is supported by legacy Chromium 53. */
      try { v.currentTime = target; }
      catch (seekError) { if (typeof v.fastSeek === "function") v.fastSeek(target); else throw seekError; }
      state.current = target;
      state.resumeAt = target;
      state.error = "";
      updateTime();
      text("tv-player-status", (delta < 0 ? "Back 10 seconds · " : "Forward 10 seconds · ") + clock(target));
    } catch (e) {
      try { v.currentTime = target; }
      catch (ignored) { text("tv-player-status", "This stream does not support seeking at the moment."); }
    }
    showControls();
  }
  function playerModal(title, items, type) {
    var html = '<div class="modal"><div class="modal-panel"><h2>' + esc(title) + '</h2><p class="modal-caption">Select an option using the remote.</p>';
    var i;
    for (i = 0; i < items.length; i += 1) {
      html += '<button class="source-item" data-action="track-select" data-track="' + i + '" data-track-type="' + type + '">' +
        '<div class="source-name">' + esc(items[i].label) + (items[i].enabled ? "  ✓" : "") + '</div></button>';
    }
    html += '<div style="margin-top:14px">' + button("close-player-modal", "Close") + '</div></div></div>';
    var box = document.getElementById("tv-player-modal");
    if (box) { box.innerHTML = html; focusFirst(); }
    state.modal = type;
    showControls();
  }
  function selectTrack(index, type) {
    if (!currentVideo) return;
    if (type === "audio") {
      var tracks = currentVideo.audioTracks, i;
      if (tracks && tracks[index]) for (i = 0; i < tracks.length; i += 1) tracks[i].enabled = i === index;
    } else if (type === "speed") {
      var speeds = [0.75, 1, 1.25, 1.5, 2];
      if (speeds[index]) {
        currentVideo.playbackRate = speeds[index];
        state.speed = speeds[index];
        var speedButton = document.querySelector('[data-action="speed"]');
        if (speedButton) speedButton.textContent = state.speed + "×";
      }
    } else {
      var captions = currentVideo.textTracks, visibleIndex = -1, j;
      if (captions) for (j = 0; j < captions.length; j += 1) {
        if (captions[j].kind === "subtitles" || captions[j].kind === "captions") {
          visibleIndex += 1;
          captions[j].mode = index > 0 && visibleIndex === index - 1 ? "showing" : "disabled";
        }
      }
    }
    closePlayerModal();
  }
  function closePlayerModal() {
    var box = document.getElementById("tv-player-modal");
    if (box) box.innerHTML = "";
    state.modal = ""; showControls(); focusFirst();
  }
  function openTrackPicker(type) {
    if (!currentVideo) return;
    var items = [], tracks, i, tr;
    if (type === "audio") {
      tracks = currentVideo.audioTracks;
      if (!tracks) return;
      for (i = 0; i < tracks.length; i += 1) {
        tr = tracks[i];
        items.push({ label: tr.label || tr.language || ("Audio " + (i + 1)), enabled: tr.enabled });
      }
      playerModal("Audio language", items, "audio");
    } else {
      tracks = currentVideo.textTracks;
      if (!tracks) return;
      var anyShowing = false;
      for (i = 0; i < tracks.length; i += 1) {
        tr = tracks[i];
        if (tr.kind === "subtitles" || tr.kind === "captions") {
          if (tr.mode === "showing") anyShowing = true;
          items.push({ label: tr.label || tr.language || ("Subtitle " + (items.length + 1)), enabled: tr.mode === "showing" });
        }
      }
      if (items.length) {
        items.unshift({ label: "Off", enabled: !anyShowing });
        playerModal("Subtitles", items, "subtitles");
      }
    }
  }
  function openSpeedPicker() {
    var values = [0.75, 1, 1.25, 1.5, 2], items = [], i;
    for (i = 0; i < values.length; i += 1) {
      items.push({ label: values[i] + "×", enabled: values[i] === state.speed });
    }
    playerModal("Playback speed", items, "speed");
  }
  function retryPlayback() {
    var position = currentVideo ? (currentVideo.currentTime || state.current) : state.resumeAt;
    if (position > 5) saveResume();
    if (progressTimer) clearInterval(progressTimer);
    if (currentVideo) {
      try { currentVideo.pause(); currentVideo.removeAttribute("src"); currentVideo.load(); } catch (e) {}
    }
    currentVideo = null;
    state.resumeAt = Math.max(0, position);
    state.error = "";
    state.ended = false;
    state.playing = false;
    state.buffering = true;
    state.lastSave = 0;
    state.modal = "";
    renderPlayer();
  }

  function exitPlayer() {
    saveResume();
    if (progressTimer) clearInterval(progressTimer);
    if (hideTimer) clearTimeout(hideTimer);
    currentVideo = null;
    state.view = "detail"; state.modal = ""; state.error = "";
    renderDetail();
  }

  function focusFirst() {
    setTimeout(function () {
      if (!root) return;
      var el = root.querySelector('[data-action]:not([disabled])');
      if (el && el.focus) el.focus();
    }, 20);
  }
  function moveFocus(direction) {
    var list = root.querySelectorAll('button:not([disabled]), input:not([disabled])');
    var active = document.activeElement, i, currentRect, candidate, rect;
    if (!active || !active.getBoundingClientRect) { if (list.length) list[0].focus(); return; }
    currentRect = active.getBoundingClientRect();
    var cx = currentRect.left + currentRect.width / 2, cy = currentRect.top + currentRect.height / 2;
    var best = null, bestScore = Infinity;
    for (i = 0; i < list.length; i += 1) {
      candidate = list[i]; if (candidate === active) continue;
      rect = candidate.getBoundingClientRect();
      if (!rect.width || !rect.height) continue;
      var x = rect.left + rect.width / 2, y = rect.top + rect.height / 2;
      var dx = x - cx, dy = y - cy, primary, secondary;
      if (direction === "left" && dx >= -1) continue;
      if (direction === "right" && dx <= 1) continue;
      if (direction === "up" && dy >= -1) continue;
      if (direction === "down" && dy <= 1) continue;
      primary = direction === "left" || direction === "right" ? Math.abs(dx) : Math.abs(dy);
      secondary = direction === "left" || direction === "right" ? Math.abs(dy) : Math.abs(dx);
      var score = primary + secondary * 2.2;
      if (score < bestScore) { bestScore = score; best = candidate; }
    }
    if (best) {
      best.focus();
      if (best.scrollIntoView) best.scrollIntoView();
    }
  }
  function back() {
    if (state.modal) {
      if (state.modal === "sources") { state.modal = ""; var m = document.getElementById("tv-modal"); if (m) m.parentNode.removeChild(m); }
      else closePlayerModal();
      return;
    }
    if (state.view === "player") { exitPlayer(); return; }
    if (state.view === "detail" || state.view === "search") { state.view = "home"; renderHome(); return; }
  }

  function renderPin() {
    root.innerHTML = '<div class="boot-screen"><div class="brand-mark">N</div><div class="boot-title">NEBULA</div>' +
      '<div class="modal" style="position:relative;background:transparent"><div class="modal-panel pin-panel"><h2>Enter your PIN</h2>' +
      '<p class="modal-caption">This Nebula library is protected.</p><input id="tv-pin" type="password" maxlength="12" inputmode="numeric" placeholder="••••">' +
      '<div class="error">' + esc(state.pinError) + '</div>' + button("submit-pin", "Continue", "primary") + '</div></div></div>';
    var pin = document.getElementById("tv-pin"); if (pin) pin.focus();
  }
  function loadCatalog() {
    request("GET", "/api/catalog", null, function (status, data) {
      if (status === 401) { state.pinRequired = true; renderPin(); return; }
      if (status !== 200) { root.innerHTML = '<div class="boot-screen"><div class="brand-mark">N</div><div class="boot-title">NEBULA</div><div class="notice error">' + esc(data.error || "Nebula could not connect to its library.") + '</div>' + button("retry", "Try again", "primary") + '</div>'; return; }
      state.catalog = data; state.view = "home"; renderHome();
    });
  }
  function submitPin() {
    var pin = document.getElementById("tv-pin");
    request("POST", "/api/pin", { pin: pin ? pin.value : "" }, function (status, data) {
      if (status !== 200) { state.pinError = data.error || "Incorrect PIN."; renderPin(); return; }
      state.pinRequired = false; state.pinError = ""; loadCatalog();
    });
  }

  function onClick(event) {
    var el = event.target;
    while (el && el !== root && !el.getAttribute("data-action")) el = el.parentNode;
    if (!el || el === root) return;
    var action = el.getAttribute("data-action"), id = el.getAttribute("data-id");
    if (action === "home") { state.view = "home"; state.modal = ""; renderHome(); }
    else if (action === "search-view") { state.view = "search"; state.searchQuery = ""; renderSearch(); }
    else if (action === "open-movie") openMovie(id);
    else if (action === "find-sources") openSources();
    else if (action === "close-modal") { state.modal = ""; var modal = document.getElementById("tv-modal"); if (modal) modal.parentNode.removeChild(modal); focusFirst(); }
    else if (action === "select-source") { if (state.loading) return; var sourceIndex = Number(el.getAttribute("data-index")); chooseSource(state.sources && state.sources[sourceIndex], state.pickerPosition); }
    else if (action === "genre") openGenre(Number(id));
    else if (action === "submit-pin") submitPin();
    else if (action === "retry") loadCatalog();
    else if (action === "resume-play") {
      if (state.ended) { currentVideo.currentTime = 0; state.ended = false; }
      if (currentVideo) { var result = currentVideo.play(); if (result && result.catch) result.catch(function () {}); }
      showPrompt(false); showControls();
    }
    else if (action === "exit-player") exitPlayer();
    else if (action === "retry-playback") retryPlayback();
    else if (action === "retry-source") {
      if (!state.loading && state.retrySource) chooseSource(state.retrySource, state.retryPosition);
    }
    else if (action === "retry-source-search") {
      if (!state.loading) openSources();
    }
    else if (action === "toggle-play") { if (currentVideo) { if (currentVideo.paused) currentVideo.play(); else currentVideo.pause(); showControls(); } }
    else if (action === "seek-back") seek(-10);
    else if (action === "seek-forward") seek(10);
    else if (action === "seek-bar") {
      if (currentVideo && currentVideo.duration) {
        var rect = el.getBoundingClientRect(), ratio = Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width));
        currentVideo.currentTime = ratio * currentVideo.duration; showControls();
      }
    }
    else if (action === "audio") openTrackPicker("audio");
    else if (action === "subtitles") openTrackPicker("subtitles");
    else if (action === "speed") openSpeedPicker();
    else if (action === "track-select") selectTrack(Number(el.getAttribute("data-track")), el.getAttribute("data-track-type"));
    else if (action === "close-player-modal") closePlayerModal();
    else if (action === "player-sources") { state.modal = "sources"; openSources(); }
  }

  function init() {
    root = document.getElementById("nebula-app");
    if (!root) return;
    root.addEventListener("click", onClick);
    root.addEventListener("submit", function (event) {
      if (event.target && event.target.id === "tv-search-form") {
        event.preventDefault();
        var input = document.getElementById("tv-search-input");
        if (input && input.value.trim()) doSearch(input.value.trim());
      }
    });
    document.addEventListener("keydown", function (event) {
      var key = event.keyCode || event.which, target = event.target;
      if (key === 461 || key === 10009 || event.key === "Escape" || (key === 8 && target.tagName !== "INPUT")) {
        event.preventDefault();
        var now = new Date().getTime();
        if (now - lastBackAt > 350) { lastBackAt = now; back(); }
        return;
      }
      if (state.view === "player") {
        if (target && target.getAttribute && target.getAttribute("data-action") === "seek-bar" && (key === 37 || key === 39)) {
          event.preventDefault(); seek(key === 37 ? -10 : 10); return;
        }
        if ((key === 37 || key === 39) && (!state.controlsVisible || !target || target.tagName === "VIDEO" || target === document.body)) {
          event.preventDefault(); seek(key === 37 ? -10 : 10); return;
        }
        if (key === 13 || key === 32) {
          if (!state.controlsVisible) { event.preventDefault(); showControls(); return; }
        }
        if (key === 37 || key === 38 || key === 39 || key === 40) {
          if (key === 38 || key === 40) showControls();
          if (state.controlsVisible) { event.preventDefault(); moveFocus(key === 37 ? "left" : key === 39 ? "right" : key === 38 ? "up" : "down"); }
        }
        if (key === 13 && target && target.tagName === "VIDEO") {
          event.preventDefault(); if (currentVideo && currentVideo.paused) currentVideo.play(); else if (currentVideo) currentVideo.pause();
        }
      } else if (key === 37 || key === 38 || key === 39 || key === 40) {
        if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA")) return;
        event.preventDefault(); moveFocus(key === 37 ? "left" : key === 39 ? "right" : key === 38 ? "up" : "down");
      }
      if (key === 13 && target && target.id === "tv-pin") submitPin();
    });
    loadCatalog();
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
}());
