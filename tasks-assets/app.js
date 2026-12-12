/* The drop boxes: a task page's (sends the job, which starts at once, then opens the job page) and the directory of
   tasks' open box (sends a request). Checks the files in the browser first (count, size, kind by first bytes); the API
   checks everything again, this only saves people a wasted upload. Nothing is stored in the browser.
   Our own test runs: a task page opened with ?t=<key> sends the key along as the form field test_key, before the
   files. It is read once and dropped from the address bar at once; it is never stored and never put on a link. No
   other use is made of the address's query.
   The visit count (ticket O, seen.js): the first files taken in a page load, and each of the browser's own refusals
   once a page load, are counted through window.tealeSeen; a task page's upload also carries the device word. When
   seen.js is not there, nothing of this happens and the page works the same.
   The visit summary (ticket P, seen.js): what happened to the drop box in this page load, kept here in memory only and
   given to seen.js for its summary: the file dialog opened or files dragged over (box), the files held, the first
   file's kind by its first bytes, the largest file's size, the seconds to the first file, what was done with the
   request box (typed, an example pressed, the usual request sent), whether an email is in its field, start pressed,
   the last thing that stopped the person (a check here, the API's refusal, a broken upload), and how it ended.
   The price door (ticket Q): a door page's drop box (data-door) is a task's with the form field door=1, so the job waits
   for its pay press on the job page; while the door is switched on (seen.js visit()) a door page's hand-in also carries
   the visit's from (and ad when the visit was paid), a task page's only when its visit was paid.
   The drop box (ticket M): each file held shows as a row inside the zone, with a small picture made in the browser only
   (never sent on its own, never stored; its browser address is given back when the row goes and when the page is
   left), its name, its size and a remove button; a new choice takes the place of the files held, as before. A
   refusal of the browser's own checks is said in its own place, once: about a file inside the zone, where the file
   would stand (the refused file is not held), on a task page with the task pages that take that kind of file
   (page data box.more; never on a door page or the open drop box); about the request or the email at that field. The
   API's refusals and a broken upload are said at the button, as before. On a task with a usual request (the line
   .usual) the start press with an empty box writes that request into the box, so the person sees what is sent, and
   sends it. A task page tells our own pages that a visit came from it (referrer policy same-origin) only once the
   test key is gone and its address holds no query; outside sites get nothing from any page, a door page never
   sends one.
   The hand-in that survives (ticket R), on a task page and a door page (the open drop box is as it was): the email
   field stands under the file line; with the switch email_required (page data box) on, an empty email is refused at
   the press, at its field. At the press, after the page's own checks, the start call (POST /starts, a small JSON body
   as text/plain, so no preflight: the task, the device word, the email, the files' bytes, the request's length and
   never its words, the test key when there is one) keeps the email before the file goes; it waits at most START_MS
   for the answer. Its bad_email is said at the email field and nothing is sent; any other end of it (a refusal, no
   answer, an API without the call) and the file goes all the same, without a start id. With one, every try of the
   press carries it as the form field start, before the files, so the API never makes two jobs of one press. A try that
   ends in a network error (not the 15 minutes, not an answer of the API) is tried again by the page itself, with the
   same files, request, email and start id, after a pause counted from the end of the broken try (PAUSE_SECOND before
   the second try, PAUSE_THIRD before the third: a connection that blinks, wifi to the cell network, leaves onLine true,
   and the tries must not all burn within a second; an online or visible event does not shorten it), then when the page
   is visible and online, else the moment it is again: at most TRIES tries a press, never two of them in the air (the
   next starts only once the earlier one has ended). A press that ended meanwhile (the page left for good) starts
   nothing, and leaves the page usable should it live on: the button on, upload_lost said.
   A try whose page came back to the front after it was hidden during the send, with the body not all sent, and that
   then makes no progress for STALL_MS is stopped by the page and counts as broken; never one whose body is all sent.
   Between two tries the status says box.again and the button stays off; after the last, upload_lost and the button,
   as before. While a phone or a tablet sends, box.keep_open stands under the status. The summary's again (seen.js) is
   how many tries the page made by itself for the last press. */
(function () {
  "use strict";
  var API = document.body.getAttribute("data-api");
  var DATA = JSON.parse(document.getElementById("dp-tasks").textContent);
  var SENT = DATA.sent;
  var BOX = DATA.box || {};      // ticket M: the remove button's word; on a task page the wrong-kind line and its table
  var MAX_BYTES = DATA.max_file_mb * 1024 * 1024;
  var DRAWN = ["jpeg", "png", "webp", "heic"];   // the kinds a row shows as a small picture (HEIC where it can be drawn)
  var START_MS = 4000, TRIES = 3, STALL_MS = 20000;   // ticket R: the start call's wait, tries a press, a frozen try
  var PAUSE_SECOND = 2000, PAUSE_THIRD = 6000;        // the pause before the page's own second and third try
  var START_RE = /^[A-Za-z0-9]{32}$/;
  var TEST_KEY = null;
  var seen = window.tealeSeen || function () {};
  var mine = document.querySelector("form.drop[data-kind=task]");
  if (mine && location.search) {
    try {
      var query = new URLSearchParams(location.search);
      if (query.has("t")) {
        TEST_KEY = query.get("t") || null;
        history.replaceState(null, "", location.pathname + location.hash);
      }
    } catch (err) { TEST_KEY = null; }
  }
  if (mine && !mine.getAttribute("data-door") && !location.search) {   // ticket M: a hop to our own pages is own
    var policy = document.querySelector("meta[name=referrer]");
    if (policy) policy.setAttribute("content", "same-origin");
  }

  function words(list) {
    var names = list.map(function (k) { return DATA.kind_names[k]; });
    return names.length > 1 ? names.slice(0, -1).join(", ") + " or " + names[names.length - 1] : names[0];
  }
  function size(n) {
    return n >= 1048576 ? (n / 1048576).toFixed(1) + " MB" : Math.max(1, Math.round(n / 1024)) + " KB";
  }
  function sniff(b) {
    function at(i, s) { for (var k = 0; k < s.length; k++) if (b[i + k] !== s.charCodeAt(k)) return false; return true; }
    if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "jpeg";
    if (b[0] === 0x89 && at(1, "PNG")) return "png";
    if (at(0, "RIFF") && at(8, "WEBP")) return "webp";
    if (at(4, "ftyp")) {
      var brands = ["heic", "heix", "heim", "heis", "hevc", "hevx", "mif1", "msf1"];
      for (var j = 0; j < brands.length; j++) if (at(8, brands[j])) return "heic";
      return null;
    }
    for (var i = 0; i < Math.min(b.length - 4, 1024); i++) if (at(i, "%PDF-")) return "pdf";
    if (at(0, "PK")) return "docx";
    return null;
  }
  function headOf(file) {
    var blob = file.slice(0, 1024);
    if (blob.arrayBuffer) return blob.arrayBuffer().then(function (a) { return new Uint8Array(a); });
    return new Promise(function (ok, bad) {
      var r = new FileReader();
      r.onload = function () { ok(new Uint8Array(r.result)); };
      r.onerror = bad;
      r.readAsArrayBuffer(blob);
    });
  }

  function setup(form) {
    var kind = form.getAttribute("data-kind");
    var t = kind === "task" ? DATA.tasks[form.getAttribute("data-task")] : null;
    var rules = t ? { accept: t.accept, max: t.max_files } : { accept: DATA.ask.accept, max: DATA.ask.max_files };
    var input = form.querySelector("input[type=file]");
    var zone = form.querySelector(".zone");
    var chosen = form.querySelector(".chosen");
    var zoneSay = form.querySelector(".zone-say");
    var statusEl = form.querySelector(".status");
    var send = form.querySelector("button[type=submit]");
    var instruction = form.querySelector("textarea");
    var email = form.querySelector("input[type=email]");
    var says = form.querySelectorAll(".field-say");
    // the request box's place and the email's: by their data-for (ticket R: on a task page the email stands first);
    // the open drop box (and a page built before ticket R) has none: the request box's place first, then the email's
    var sayReq = form.querySelector(".field-say[data-for=instruction]") || says[0];
    var sayMail = form.querySelector(".field-say[data-for=email]") || says[1];
    var keepEl = form.querySelector(".keep-open");          // ticket R: the line under the status while a phone sends
    var usualEl = form.querySelector(".usual");
    var usual = usualEl ? usualEl.getAttribute("data-text") : null;
    var more = t && !form.getAttribute("data-door") ? BOX.more : null;   // the task pages that take another kind
    var files = [];         // the files held: { file, kind (by its first bytes, null when not known), url (its picture) }
    var counted = {};   // the steps of this page load already counted: files once, each refusal once
    var st = fresh();       // what happened in this page load, for the visit summary (ticket P)
    // ticket R: the press under way, from the press to its end: { start (its id or null), fields (what the press
    // sends), tries, xhr (the try in the air, or null), waiting (for the page to be visible and online), hidden (the
    // page was hidden while this try was in the air), all (its body is all sent), stall (the timer of a frozen try),
    // pause (the timer of the pause before the next try), stopped (the page stopped this try) }. Never two presses,
    // never two tries of one press in the air.
    var press = null;
    var tries = kind === "task" ? TRIES : 1;                 // the open drop box tries once, as before ticket R
    var keepLine = kind === "task" && keepEl && BOX.keep_open && (seen.device === "phone" || seen.device === "tablet")
      ? BOX.keep_open : "";

    function fresh() {
      return { box: false, first: null, typed: false, example: 0, usual: false, pressed: false, stop: null,
               sending: false, sent: false, again: 0 };
    }
    function given() {      // the drop box's own words for seen.js's summary
      var big = 0;
      files.forEach(function (h) { if (h.file.size > big) big = h.file.size; });
      return { box: st.box, files: files.length, kind: files.length ? files[0].kind : null,
               size: files.length ? big : null, first: st.first, typed: st.typed, example: st.example,
               usual: st.usual, email: !!(email && email.value.trim()), pressed: st.pressed, stop: st.stop,
               sending: st.sending, sent: st.sent, again: st.again };
    }
    if (seen.summary) seen.summary(given, "drop");
    if (seen.renew) seen.renew(function () {   // a new page load, a new story (a press still under way goes on in it)
      counted = {};
      st = fresh();
      if (press) {
        st.pressed = st.sending = true;
        st.again = Math.max(0, press.tries - 1);
      }
    });

    function count(step, why) {
      var key = step + (why ? " " + why : "");
      if (counted[key]) return;
      counted[key] = true;
      seen(why ? { step: step, why: why } : { step: step });
    }
    function say(text, cls) {
      statusEl.textContent = text || "";
      statusEl.className = "status" + (cls ? " " + cls : "");
    }
    function tell(place, text, field) {   // a refusal said at its field (empty text: none any more)
      place.textContent = text || "";
      if (text) field.setAttribute("aria-invalid", "true");
      else field.removeAttribute("aria-invalid");
    }
    function inZone(lines) {   // the zone's refusals: [[sentence, the refused file's kind for the line after it]]
      zoneSay.textContent = "";
      lines.forEach(function (line, n) {
        zoneSay.appendChild(document.createTextNode((n ? " " : "") + line[0]));
        var links = line[1] && more && more[line[1]];
        if (!links || !BOX.elsewhere) return;
        var parts = BOX.elsewhere.replace("{kind}", DATA.kind_names[line[1]]).split("{links}");
        zoneSay.appendChild(document.createTextNode(" " + parts[0]));
        links.forEach(function (l, i) {
          var a = document.createElement("a");
          a.href = l[0];
          a.textContent = l[1];
          if (i) zoneSay.appendChild(document.createTextNode(", "));
          zoneSay.appendChild(a);
        });
        zoneSay.appendChild(document.createTextNode(parts[1] || ""));
      });
    }
    function refusal(code) {
      var R = SENT.refusals;
      if (code === "too_many") return rules.max > 1 ? R.too_many.replace("{n}", rules.max) : R.too_many_one;
      if (code === "wrong_type") return R.wrong_type.replace("{kinds}", words(rules.accept));
      if (kind === "ask" && code === "bad_email") return R.bad_email_ask;
      return R[code] || null;
    }
    function refuse(code) {   // one of the browser's own checks stops the person: counted once, the last stop
      count("refused", code);
      st.stop = code;
      return refusal(code);
    }
    function letGo(list) {    // the small pictures' browser addresses are given back
      list.forEach(function (h) {
        if (h.url) { try { URL.revokeObjectURL(h.url); } catch (e) { /* nothing more to give back */ } }
        h.url = null;
      });
    }
    function picture(h) {     // drawn in the browser from the file itself; a PDF (or any other kind) gets a page icon
      var pic = document.createElement("span");
      pic.setAttribute("aria-hidden", "true");
      if (DRAWN.indexOf(h.kind) < 0 || !window.URL || !URL.createObjectURL) {
        pic.className = "pic icon icon-page";
        return pic;
      }
      pic.className = "pic";
      if (!h.url) h.url = URL.createObjectURL(h.file);
      var img = document.createElement("img");
      img.alt = "";
      img.decoding = "async";
      img.onerror = function () { img.hidden = true; pic.className = "pic icon icon-picture"; };   // HEIC, not drawn
      img.src = h.url;
      pic.appendChild(img);
      return pic;
    }
    function show() {         // a row per file held; none: the zone in its first state
      chosen.textContent = "";
      files.forEach(function (h) {
        var li = document.createElement("li");
        var nm = document.createElement("span"); nm.className = "nm"; nm.textContent = h.file.name;
        var sz = document.createElement("span"); sz.className = "sz"; sz.textContent = size(h.file.size);
        var rm = document.createElement("button");
        rm.type = "button";
        rm.className = "remove";
        rm.textContent = BOX.remove;
        rm.setAttribute("aria-label", BOX.remove + " " + h.file.name);
        rm.addEventListener("click", function () { remove(h); });
        li.appendChild(picture(h)); li.appendChild(nm); li.appendChild(sz); li.appendChild(rm);
        chosen.appendChild(li);
      });
    }
    function remove(h) {
      var at = files.indexOf(h);
      if (at < 0) return;
      files.splice(at, 1);
      letGo([h]);
      show();
      inZone([]);
      if (!st.sending) say("");
      var next = chosen.querySelectorAll(".remove")[Math.min(at, files.length - 1)];
      (next || input).focus();   // the next row's button, or the zone itself when no file is left
    }
    function kindOf(file) {     // the kind by its first bytes; null: not one we know; undefined: could not be read
      return headOf(file).then(sniff, function () { return undefined; });
    }
    function take(list) {       // a new choice takes the place of the files held; the refused files are not held
      var picked = Array.prototype.slice.call(list || []);
      input.value = "";         // the rows are the files: the same file can be chosen again after its removal
      if (!picked.length) return Promise.resolve();   // the dialog closed without a file: nothing changes
      if (st.first === null && seen.since) st.first = seen.since();
      count("files");
      say("");
      letGo(files);
      files = [];
      show();
      inZone([]);
      if (picked.length > rules.max) {
        inZone([[refuse("too_many")]]);
        return Promise.resolve();
      }
      return Promise.all(picked.map(kindOf)).then(function (kinds) {
        var held = [], why = [], said = {};
        picked.forEach(function (f, i) {
          var k = kinds[i] === undefined ? null : kinds[i];   // unread: the API checks it again
          var code = f.size > MAX_BYTES ? "too_big" : f.size === 0 ? "empty_file" :
            kinds[i] !== undefined && (!k || rules.accept.indexOf(k) < 0) ? "wrong_type" : null;
          if (!code) held.push({ file: f, kind: k, url: null });
          else if (!said[code]) { said[code] = true; why.push([refuse(code), code === "wrong_type" ? k : null]); }
        });
        files = held;
        show();
        inZone(why);
      });
    }

    input.addEventListener("change", function () { take(input.files); });
    input.addEventListener("click", function () { st.box = true; });   // the file dialog opens
    ["dragenter", "dragover"].forEach(function (ev) {
      zone.addEventListener(ev, function (e) { e.preventDefault(); zone.classList.add("over"); st.box = true; });
    });
    ["dragleave", "drop"].forEach(function (ev) {
      zone.addEventListener(ev, function () { zone.classList.remove("over"); });
    });
    zone.addEventListener("drop", function (e) {
      e.preventDefault();
      if (e.dataTransfer && e.dataTransfer.files) take(e.dataTransfer.files);
    });
    instruction.addEventListener("input", function () {   // typing (an example or the usual sets it quietly)
      st.typed = true;
      st.usual = false;
      tell(sayReq, "", instruction);
    });
    email.addEventListener("input", function () { tell(sayMail, "", email); });
    if (kind === "task") {
      Array.prototype.forEach.call(form.querySelectorAll(".example"), function (b, i) {
        b.addEventListener("click", function () {
          st.example = i + 1;
          st.usual = false;
          instruction.value = b.getAttribute("data-text");
          tell(sayReq, "", instruction);
          instruction.focus();
        });
      });
    }
    window.addEventListener("pagehide", function () { letGo(files); });
    window.addEventListener("pageshow", function (e) { if (e.persisted) show(); });   // the pictures, made again

    // ---------- ticket R: the press, the start call and the tries ----------
    function visible() { return document.visibilityState !== "hidden"; }
    function online() { return !window.navigator || window.navigator.onLine !== false; }
    function keep(on) { if (keepEl) keepEl.textContent = on ? keepLine : ""; }
    function over(p) {        // the press has ended without a job: the button on again
      if (p.stall) clearTimeout(p.stall);
      if (p.pause) clearTimeout(p.pause);
      p.stall = p.pause = null;
      press = null;
      st.sending = false;
      send.disabled = false;
      keep(false);
    }
    function begin(p) {       // the start call: the email kept before the file goes; it never stops a hand-in
      var x = new XMLHttpRequest(), done = false;
      function then(id) {
        if (done || press !== p) return;
        done = true;
        p.start = id;
        handIn(p);
      }
      try {
        var body = { task: t.slug, email: p.fields.email, bytes: p.bytes, request_len: p.fields.instruction.length };
        if (seen.device) body.device = seen.device;
        if (TEST_KEY) body.test_key = TEST_KEY;
        x.open("POST", API + "/starts");
        x.timeout = START_MS;
        x.onload = function () {
          var data = null;
          try { data = JSON.parse(x.responseText); } catch (err) { data = null; }
          if (!done && press === p && x.status === 400 && data && data.error === "bad_email") {
            done = true;       // said at the email field (without "you can leave it empty" while it is required)
            over(p);
            st.stop = "bad_email";
            say("");
            tell(sayMail, BOX.email_required === true ? SENT.refusals.bad_email_ask : refusal("bad_email"), email);
            email.focus();
            return;
          }
          then(x.status === 201 && data && data.ok && START_RE.test(String(data.start)) ? data.start : null);
        };
        x.onerror = x.ontimeout = x.onabort = function () { then(null); };
        x.send(JSON.stringify(body));
      } catch (err) { then(null); }
    }
    function handIn(p) {      // one try of the press, with what the press holds
      if (press !== p) return;
      if (!p.fd) {
        var f = p.fields, fd = new FormData(), visit = f.visit;
        if (t) fd.append("task", t.slug);
        if (t && TEST_KEY) fd.append("test_key", TEST_KEY);   // before the files: the API reads it first
        if (t && seen.device) fd.append("device", seen.device);   // phone, tablet or desktop (ticket O)
        if (t && form.getAttribute("data-door")) fd.append("door", "1");
        if (visit && (visit.ad || form.getAttribute("data-door"))) {
          fd.append("from", visit.from);
          if (visit.ad) fd.append("ad", visit.ad);
        }
        fd.append("instruction", f.instruction);
        fd.append("email", f.email);
        if (p.start) fd.append("start", p.start);              // ticket R: before the files, as the test key
        f.files.forEach(function (h) { fd.append("file", h.file, h.file.name); });
        p.fd = fd;
      }
      var xhr = new XMLHttpRequest();
      p.xhr = xhr;
      p.tries += 1;
      p.all = p.stopped = false;
      p.hidden = !visible();   // the first try may start hidden (the start call came back while the page was away)
      st.again = p.tries - 1;  // the tries the page made by itself for this press
      xhr.open("POST", API + (kind === "task" ? "/jobs" : "/asks"));
      xhr.timeout = 900000;
      xhr.upload.onprogress = function (ev) {
        if (p.xhr !== xhr) return;
        if (ev.lengthComputable) {
          say(SENT.uploading + " " + Math.floor(100 * ev.loaded / ev.total) + "%");
          if (ev.loaded >= ev.total) p.all = true;
        }
        if (p.stall) watch(p);   // it moves: its 20 seconds start again
      };
      xhr.upload.onload = function () { if (p.xhr === xhr) p.all = true; };
      xhr.onload = function () {
        if (p.xhr !== xhr) return;
        p.xhr = null;
        var data = null;
        try { data = JSON.parse(xhr.responseText); } catch (err) { data = null; }
        st.sending = false;
        if (xhr.status === 201 && data && data.ok) {
          st.sent = true;
          if (kind === "task" && data.job_id) {
            if (p.stall) clearTimeout(p.stall);
            keep(false);
            say(SENT.uploaded, "ok");
            location.href = "/job/#" + encodeURIComponent(data.job_id);
            return;
          }
          if (kind === "ask") {
            press = null;
            Array.prototype.forEach.call(form.querySelectorAll(".zone, label, textarea, input, .send-row"),
              function (el) { el.hidden = true; });
            say(DATA.ask.thanks, "ok");
            return;
          }
        }
        over(p);
        st.sent = false;
        st.stop = data && typeof data.error === "string" ? data.error : "other";
        say((data && (refusal(data.error) || data.message)) || SENT.refusals.other, "bad");
      };
      xhr.onerror = function () { if (p.xhr === xhr) broken(p); };
      xhr.onabort = function () { if (p.xhr === xhr && p.stopped) broken(p); };   // stopped by the page, and ended
      xhr.ontimeout = function () { if (p.xhr === xhr) lost(p); };              // the 15 minutes: no try again
      xhr.send(p.fd);
    }
    function broken(p) {      // the try ended without an answer: the next one, by itself, once the page can send
      if (p.stall) clearTimeout(p.stall);
      p.stall = null;
      p.xhr = null;
      if (p.tries >= tries) return lost(p);
      p.waiting = true;
      say(BOX.again || SENT.uploading);
      p.pause = setTimeout(function () {   // the pause before the next try, from the end of this one
        p.pause = null;
        if (press === p) resume();          // a press that ended meanwhile starts nothing
      }, p.tries === 1 ? PAUSE_SECOND : PAUSE_THIRD);
    }
    function lost(p) {        // the last try broke off too, or the 15 minutes are over: as before ticket R
      p.xhr = null;
      over(p);
      st.stop = "network";
      say(SENT.upload_lost, "bad");
    }
    function resume() {       // a try that waits goes now, once its pause is over and the page is visible and online
      var p = press;
      if (!p || !p.waiting || p.pause || !visible() || !online()) return;
      p.waiting = false;
      handIn(p);
    }
    function watch(p) {       // the page came back during a send: a try that makes no progress for STALL_MS is frozen
      if (p.stall) clearTimeout(p.stall);
      p.stall = setTimeout(function () {
        p.stall = null;
        if (press !== p || !p.xhr || p.all) return;   // never while the body is all sent and the answer is awaited
        p.stopped = true;
        p.xhr.abort();        // its abort event ends it (broken); only then the next try starts
      }, STALL_MS);
    }
    function back() {         // the page is in front again
      var p = press;
      if (!p) return;
      if (kind === "task" && p.xhr && p.hidden && !p.all) watch(p);
      resume();
    }
    document.addEventListener("visibilitychange", function () {
      var p = press;
      if (!p) return;
      if (visible()) return back();
      if (p.stall) clearTimeout(p.stall);   // hidden again: the 20 seconds count from the next return
      p.stall = null;
      if (p.xhr) p.hidden = true;
    });
    window.addEventListener("pageshow", back);
    window.addEventListener("online", resume);
    window.addEventListener("pagehide", function (e) {   // the page is left for good: a try that waits never starts
      if (e && e.persisted) return;
      var p = press;
      if (!p || p.xhr) return;
      if (p.pause) clearTimeout(p.pause);
      p.pause = null;
      press = null;
      // should the page live on all the same (a phone that put it away without a reload), it is usable: the button
      // on, the sentence after the last broken try; st and the summary stay as they are (sending)
      send.disabled = false;
      keep(false);
      say(SENT.upload_lost, "bad");
    });

    form.addEventListener("submit", function (e) {
      e.preventDefault();
      if (press) return;      // a press under way: never a second one (its button is off too)
      st.pressed = true;
      tell(sayReq, "", instruction);
      tell(sayMail, "", email);
      if (!instruction.value.trim() && !usual) {
        tell(sayReq, refuse("no_instruction"), instruction);
        instruction.focus();
        return;
      }
      if (kind === "ask" && !email.value.trim()) { tell(sayMail, refuse("no_email"), email); email.focus(); return; }
      if (kind === "task" && BOX.email_required === true && !email.value.trim()) {   // ticket R: the switch on
        refuse("no_email");
        tell(sayMail, BOX.email_needed, email);
        email.focus();
        return;
      }
      if (!files.length) { inZone([[refuse("no_file")]]); return; }
      if (!instruction.value.trim()) {   // the usual request, written into the box so it is seen, and sent
        instruction.value = usual;
        st.usual = true;
      }
      inZone([]);
      var bytes = 0;
      files.forEach(function (h) { bytes += h.file.size; });
      press = { start: null, fd: null, tries: 0, xhr: null, waiting: false, hidden: false, all: false, stall: null,
                pause: null, stopped: false, bytes: bytes,
                fields: { instruction: instruction.value.trim(), email: (email.value || "").trim(),
                          visit: t && seen.visit ? seen.visit() : null,   // ticket Q: only while the door is on
                          files: files.slice() } };
      send.disabled = true;
      st.sending = true;
      st.again = 0;
      say(SENT.uploading);
      keep(true);
      if (kind === "task") begin(press);
      else handIn(press);
    });
  }

  Array.prototype.forEach.call(document.querySelectorAll("form.drop"), setup);
})();
