/* Xusuus-Qoys: digital family album in plain JavaScript */
(() => {
  'use strict';

  const $ = (id) => document.getElementById(id);
  const el = (tag, className = '', text = '') => {
    const node = document.createElement(tag);
    node.className = className;
    node.textContent = text;
    return node;
  };

  const VIEWS = {
    home: ['Home', 'fa-house'], album: ['My Album', 'fa-images'], family: ['Family Members', 'fa-people-roof'],
    memories: ['Memories', 'fa-calendar-days'], favorites: ['Favorites', 'fa-heart'], settings: ['Settings', 'fa-gear']
  };
  const MEMBERS = ['Father', 'Mother', 'Siblings', 'Children'];

  let db;
  let photos = [];   // { id, title, member, date, story, favorite, blob, url }
  let view = 'home';
  let member = 'All';
  let shown = [];    // ids currently in the gallery, used by the lightbox arrows
  let openId = null;
  let editId = null;

  /* ---------- IndexedDB wrapper ---------- */
  function openDb() {
    return new Promise((resolve, reject) => {
      const request = indexedDB.open('xusuus-qoys', 1);
      request.onupgradeneeded = () => request.result.createObjectStore('photos', { keyPath: 'id' });
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  }

  // Run one store action and wait until the transaction is committed
  function dbRun(mode, action) {
    return new Promise((resolve, reject) => {
      const transaction = db.transaction('photos', mode);
      const request = action(transaction.objectStore('photos'));
      transaction.oncomplete = () => resolve(request.result);
      transaction.onabort = transaction.onerror = () => reject(transaction.error);
    });
  }

  const put = ({ url, ...record }) => dbRun('readwrite', (store) => store.put(record));

  // Shrink large images before saving them
  async function compress(file) {
    const image = await createImageBitmap(file);
    const scale = Math.min(1, 1600 / Math.max(image.width, image.height));
    const canvas = el('canvas');
    canvas.width = Math.round(image.width * scale);
    canvas.height = Math.round(image.height * scale);
    const context = canvas.getContext('2d');
    context.fillStyle = '#fff';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    return new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.85));
  }

  const niceDate = (date) =>
    new Date(`${date}T00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });

  const find = (id) => photos.find((p) => p.id === id);

  /* ---------- Rendering ---------- */
  function visiblePhotos() {
    const query = $('search').value.trim().toLowerCase();
    let list = [...photos].sort((a, b) => b.date.localeCompare(a.date));
    // A search always looks through the whole album
    if (query) return list.filter((p) => `${p.title} ${p.story} ${p.member}`.toLowerCase().includes(query));
    if (view === 'favorites') list = list.filter((p) => p.favorite);
    if (view === 'family' && member !== 'All') list = list.filter((p) => p.member === member);
    if (view === 'home') list = list.slice(0, 8);
    return list;
  }

  function card(photo) {
    const article = el('article', 'card');
    const open = el('button', 'open');
    const img = el('img');
    img.src = photo.url;
    img.alt = photo.title;
    img.loading = 'lazy';
    open.append(img);
    open.addEventListener('click', () => showPhoto(photo.id));

    const meta = el('p', 'meta');
    meta.append(el('span', 'tag', photo.member), niceDate(photo.date));

    const heart = el('button', `heart ${photo.favorite ? 'fa-solid' : 'fa-regular'} fa-heart`);
    heart.setAttribute('aria-label', 'Favorite');
    heart.setAttribute('aria-pressed', photo.favorite);
    heart.addEventListener('click', async () => {
      try {
        await put({ ...photo, favorite: !photo.favorite });
        photo.favorite = !photo.favorite;
        render();
      } catch { $('status').textContent = 'Could not save the favorite.'; }
    });

    article.append(open, el('h4', '', photo.title), meta, heart);
    return article;
  }

  function render() {
    const searching = $('search').value.trim() !== '';
    $('heading').textContent = searching ? 'Search results' : VIEWS[view][0];
    $('nav').replaceChildren(...Object.entries(VIEWS).map(([key, [label, icon]]) => {
      const button = el('button', key === view ? 'active' : '');
      button.append(el('i', `fa-solid ${icon}`), label);
      button.addEventListener('click', () => { view = key; $('search').value = ''; render(); });
      return button;
    }));

    $('settings').hidden = view !== 'settings' || searching;
    $('chips').replaceChildren(...(view === 'family' && !searching ? ['All', ...MEMBERS] : []).map((name) => {
      const count = photos.filter((p) => name === 'All' || p.member === name).length;
      const chip = el('button', `btn${name === member ? ' active' : ''}`, `${name} (${count})`);
      chip.addEventListener('click', () => { member = name; render(); });
      return chip;
    }));

    const list = view === 'settings' && !searching ? [] : visiblePhotos();
    shown = list.map((p) => p.id);
    const nodes = [];
    let year = '';
    list.forEach((photo) => {
      // Memories are grouped by the year the photo was taken
      if (view === 'memories' && !searching && photo.date.slice(0, 4) !== year) {
        year = photo.date.slice(0, 4);
        nodes.push(el('h3', '', year));
      }
      nodes.push(card(photo));
    });
    if (!list.length && (view !== 'settings' || searching)) {
      nodes.push(el('p', 'empty', searching ? 'No photos match your search.'
        : photos.length ? 'No photos here yet.' : 'Your album is empty. Press Add photo to save your first memory.'));
    }
    $('gallery').replaceChildren(...nodes);
  }

  /* ---------- Lightbox ---------- */
  function showPhoto(id) {
    const photo = find(id);
    openId = id;
    $('bigImg').src = photo.url;
    $('bigImg').alt = $('bigTitle').textContent = photo.title;
    $('bigMeta').textContent = `${photo.member}, ${niceDate(photo.date)}`;
    $('bigStory').textContent = photo.story || 'No story written yet.';
    if (!$('lightbox').open) $('lightbox').showModal();
    $('page').classList.remove('flip');
    void $('page').offsetWidth; // restart the page-flip animation
    $('page').classList.add('flip');
  }

  function turnPage(step) {
    if (!shown.length) return;
    const index = shown.indexOf(openId) + step;
    showPhoto(shown[(index + shown.length) % shown.length]);
  }

  /* ---------- Add, edit and delete ---------- */
  function openEditor(photo) {
    $('form').reset();
    editId = photo?.id ?? null;
    $('formTitle').textContent = photo ? 'Edit photo' : 'Add photo';
    $('formError').textContent = '';
    $('file').required = !photo;
    const today = new Date().toLocaleDateString('en-CA');
    $('date').max = today;
    $('date').value = photo?.date ?? today;
    if (photo) ['title', 'member', 'story'].forEach((key) => { $(key).value = photo[key]; });
    $('editor').showModal();
  }

  $('form').addEventListener('submit', async (event) => {
    event.preventDefault();
    const title = $('title').value.trim();
    if (!title) { $('formError').textContent = 'Give the photo a title.'; return; }
    const old = find(editId);
    const file = $('file').files[0];
    $('saveBtn').disabled = true;
    try {
      const photo = {
        id: old?.id ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`,
        title, member: $('member').value, date: $('date').value, story: $('story').value.trim(),
        favorite: old?.favorite ?? false,
        blob: file ? await compress(file) : old.blob
      };
      await put(photo);
      if (old && file) URL.revokeObjectURL(old.url);
      photo.url = old && !file ? old.url : URL.createObjectURL(photo.blob);
      if (old) Object.assign(old, photo);
      else photos.push(photo);
      $('editor').close();
      render();
    } catch (error) {
      console.error(error);
      $('formError').textContent = 'Could not save. Try a JPG or PNG, or free up some storage.';
    } finally {
      $('saveBtn').disabled = false;
    }
  });

  $('editBtn').addEventListener('click', () => {
    $('lightbox').close();
    openEditor(find(openId));
  });

  $('deleteBtn').addEventListener('click', async () => {
    const photo = find(openId);
    if (!confirm(`Delete "${photo.title}" permanently?`)) return;
    try {
      await dbRun('readwrite', (store) => store.delete(openId));
    } catch { $('status').textContent = 'Could not delete the photo.'; return; }
    URL.revokeObjectURL(photo.url);
    photos = photos.filter((p) => p !== photo);
    $('lightbox').close();
    render();
  });

  /* ---------- Download the album as one HTML page ---------- */
  const escapeHtml = (text) => text.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  const toDataUrl = (blob) => new Promise((resolve) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.readAsDataURL(blob);
  });

  $('exportBtn').addEventListener('click', async () => {
    if (!photos.length) { $('status').textContent = 'Add a photo before downloading.'; return; }
    const pages = await Promise.all([...photos].sort((a, b) => a.date.localeCompare(b.date)).map(async (p) =>
      `<section><img src="${await toDataUrl(p.blob)}" alt=""><h2>${escapeHtml(p.title)}${p.favorite ? ' ♥' : ''}</h2>
<p><i>${p.member}, ${niceDate(p.date)}</i></p><p style="white-space:pre-wrap">${escapeHtml(p.story)}</p></section>`));
    const html = `<!DOCTYPE html><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Xusuus-Qoys</title>
<style>body{max-width:700px;margin:auto;padding:16px;background:#f6eedd;color:#45311f;font-family:Georgia,serif}section{background:#fffaf0;padding:16px;margin:24px 0}img{max-width:100%}</style>
<h1>Xusuus-Qoys</h1>${pages.join('')}`;
    const link = el('a');
    link.href = URL.createObjectURL(new Blob([html], { type: 'text/html' }));
    link.download = 'xusuus-qoys-album.html';
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  });

  /* ---------- Theme (LocalStorage) ---------- */
  function setTheme(theme) {
    document.documentElement.dataset.theme = $('theme').value = theme === 'night' ? 'night' : 'cream';
    try { localStorage.setItem('xusuus:theme', theme); } catch { /* storage blocked */ }
  }

  /* ---------- Events and start ---------- */
  $('theme').addEventListener('change', () => setTheme($('theme').value));
  $('search').addEventListener('input', render);
  $('addBtn').addEventListener('click', () => openEditor());
  $('cancelBtn').addEventListener('click', () => $('editor').close());
  $('closeBtn').addEventListener('click', () => $('lightbox').close());
  $('prevBtn').addEventListener('click', () => turnPage(-1));
  $('nextBtn').addEventListener('click', () => turnPage(1));
  $('lightbox').addEventListener('keydown', (event) => {
    if (event.key === 'ArrowLeft') turnPage(-1);
    if (event.key === 'ArrowRight') turnPage(1);
  });

  async function init() {
    let theme = 'cream';
    try { theme = localStorage.getItem('xusuus:theme') || theme; } catch { /* storage blocked */ }
    setTheme(theme);
    $('addBtn').disabled = true;
    render();
    try {
      db = await openDb();
      photos = (await dbRun('readonly', (store) => store.getAll()))
        .map((p) => ({ ...p, url: URL.createObjectURL(p.blob) }));
      $('addBtn').disabled = false;
      render();
    } catch (error) {
      console.error(error);
      $('status').textContent = 'Photo storage is unavailable. Turn off private browsing and reload.';
    }
  }

  init();
})();
