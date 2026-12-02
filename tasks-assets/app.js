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
   request box (typed, an example pressed), whether an email is in its field, start pressed, the last thing that
   stopped the person (a check here, the API's refusal, a broken upload), and how it ended.
   The price door (ticket Q): a door page's drop box (data-door) is a task's with the form field door=1, so the job waits
   for its pay press on the job page; while the door is switched on (seen.js visit()) a door page's hand-in also carries
   the visit's from (and ad when the visit was paid), a task page's only when its visit was paid. */
(function () {
  "use strict";
  var API = document.body.getAttribute("data-api");
  var DATA = JSON.parse(document.getElementById("dp-tasks").textContent);
  var SENT = DATA.sent;
  var MAX_BYTES = DATA.max_file_mb * 1024 * 1024;
  var TEST_KEY = null;
  var seen = window.tealeSeen || function () {};
  if (document.querySelector("form.drop[data-kind=task]") && location.search) {
    try {
      var query = new URLSearchParams(location.search);
      if (query.has("t")) {
        TEST_KEY = query.get("t") || null;
        history.replaceState(null, "", location.pathname + location.hash);
      }
    } catch (err) { TEST_KEY = null; }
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
    var statusEl = form.querySelector(".status");
    var send = form.querySelector("button[type=submit]");
    var instruction = form.querySelector("textarea");
    var email = form.querySelector("input[type=email]");
    var files = [];
    var counted = {};   // the steps of this page load already counted: files once, each refusal once
    var firstKind = null;   // the first file's kind by its first bytes (null: not known, or not one of ours)
    var st = fresh();       // what happened in this page load, for the visit summary (ticket P)

    function fresh() {
      return { box: false, first: null, typed: false, example: 0, pressed: false, stop: null, sending: false,
               sent: false };
    }
    function given() {      // the drop box's own words for seen.js's summary
      var big = 0;
      files.forEach(function (f) { if (f.size > big) big = f.size; });
      return { box: st.box, files: files.length, kind: firstKind, size: files.length ? big : null, first: st.first,
               typed: st.typed, example: st.example, email: !!(email && email.value.trim()), pressed: st.pressed,
               stop: st.stop, sending: st.sending, sent: st.sent };
    }
    if (seen.summary) seen.summary(given, "drop");
    if (seen.renew) seen.renew(function () { counted = {}; st = fresh(); });   // a new page load, a new story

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
    function refusal(code) {
      var R = SENT.refusals;
      if (code === "too_many") return rules.max > 1 ? R.too_many.replace("{n}", rules.max) : R.too_many_one;
      if (code === "wrong_type") return R.wrong_type.replace("{kinds}", words(rules.accept));
      if (kind === "ask" && code === "bad_email") return R.bad_email_ask;
      return R[code] || null;
    }
    function show() {
      chosen.innerHTML = "";
      files.forEach(function (f) {
        var li = document.createElement("li");
        var nm = document.createElement("span"); nm.className = "nm"; nm.textContent = f.name;
        var sz = document.createElement("span"); sz.className = "sz"; sz.textContent = size(f.size);
        li.appendChild(nm); li.appendChild(sz); chosen.appendChild(li);
      });
    }
    function refuse(code) {   // one of the browser's own checks stops the person: said, and counted once
      say(code === "empty_file" ? SENT.refusals.empty_file : refusal(code), "bad");
      count("refused", code);
      st.stop = code;
    }
    function check(list) {
      if (!list.length) { refuse("no_file"); return Promise.resolve(false); }
      if (list.length > rules.max) { refuse("too_many"); return Promise.resolve(false); }
      for (var i = 0; i < list.length; i++) {
        if (list[i].size > MAX_BYTES) { refuse("too_big"); return Promise.resolve(false); }
        if (list[i].size === 0) { refuse("empty_file"); return Promise.resolve(false); }
      }
      return Promise.all(list.map(headOf)).then(function (heads) {
        for (var i = 0; i < heads.length; i++) {
          var k = sniff(heads[i]);
          if (!k || rules.accept.indexOf(k) < 0) { refuse("wrong_type"); return false; }
        }
        return true;
      }, function () { return true; });
    }
    function take(list) {
      files = Array.prototype.slice.call(list || []);
      show();
      say("");
      firstKind = null;
      if (files.length) {
        if (st.first === null && seen.since) st.first = seen.since();
        headOf(files[0]).then(function (h) { firstKind = sniff(h); }, function () { firstKind = null; });
        count("files");
        check(files);
      }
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
    instruction.addEventListener("input", function () { st.typed = true; });   // typing (an example sets it quietly)
    if (kind === "task") {
      Array.prototype.forEach.call(document.querySelectorAll(".example"), function (b, i) {
        b.addEventListener("click", function () {
          st.example = i + 1;
          instruction.value = b.getAttribute("data-text");
          instruction.focus();
          form.scrollIntoView({ behavior: "smooth", block: "start" });
        });
      });
    }

    form.addEventListener("submit", function (e) {
      e.preventDefault();
      st.pressed = true;
      if (!instruction.value.trim()) { refuse("no_instruction"); instruction.focus(); return; }
      if (kind === "ask" && !email.value.trim()) { refuse("no_email"); email.focus(); return; }
      check(files).then(function (ok) {
        if (!ok) return;
        var fd = new FormData();
        if (t) fd.append("task", t.slug);
        if (t && TEST_KEY) fd.append("test_key", TEST_KEY);   // before the files: the API reads it first
        if (t && seen.device) fd.append("device", seen.device);   // phone, tablet or desktop (ticket O)
        var visit = t && seen.visit ? seen.visit() : null;        // ticket Q: only while the door is switched on
        if (t && form.getAttribute("data-door")) fd.append("door", "1");
        if (visit && (visit.ad || form.getAttribute("data-door"))) {
          fd.append("from", visit.from);
          if (visit.ad) fd.append("ad", visit.ad);
        }
        fd.append("instruction", instruction.value.trim());
        fd.append("email", (email.value || "").trim());
        files.forEach(function (f) { fd.append("file", f, f.name); });
        var xhr = new XMLHttpRequest();
        xhr.open("POST", API + (kind === "task" ? "/jobs" : "/asks"));
        xhr.timeout = 900000;
        send.disabled = true;
        st.sending = true;
        say(SENT.uploading);
        xhr.upload.onprogress = function (ev) {
          if (ev.lengthComputable) say(SENT.uploading + " " + Math.floor(100 * ev.loaded / ev.total) + "%");
        };
        xhr.onload = function () {
          var data = null;
          try { data = JSON.parse(xhr.responseText); } catch (err) { data = null; }
          st.sending = false;
          if (xhr.status === 201 && data && data.ok) {
            st.sent = true;
            if (kind === "task" && data.job_id) {
              say(SENT.uploaded, "ok");
              location.href = "/job/#" + encodeURIComponent(data.job_id);
              return;
            }
            if (kind === "ask") {
              Array.prototype.forEach.call(form.querySelectorAll(".zone, label, textarea, input, .send-row"),
                function (el) { el.hidden = true; });
              say(DATA.ask.thanks, "ok");
              return;
            }
          }
          st.sent = false;
          st.stop = data && typeof data.error === "string" ? data.error : "other";
          send.disabled = false;
          say((data && (refusal(data.error) || data.message)) || SENT.refusals.other, "bad");
        };
        xhr.onerror = xhr.ontimeout = function () {
          st.sending = false;
          st.stop = "network";
          send.disabled = false;
          say(SENT.upload_lost, "bad");
        };
        xhr.send(fd);
      });
    });
  }

  Array.prototype.forEach.call(document.querySelectorAll("form.drop"), setup);
})();
