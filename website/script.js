/* Page behavior for the mockup. It loads after the Wavefront script, which
   has already turned each number input into a stepper by the time this runs. */
(function () {
  'use strict';

  function each(selector, run, root) {
    Array.prototype.forEach.call((root || document).querySelectorAll(selector), run);
  }

  /* Writes a number the way the field's step prints it, within its limits.
     "input" has the kit refresh its step buttons. "change" is left out, since
     that is what the size fields listen to. */
  function setNumber(field, value) {
    var places = (String(field.step).split('.')[1] || '').length;
    var next = Math.min(Number(field.max), Math.max(Number(field.min), value));
    field.value = next.toFixed(places);
    field.dispatchEvent(new Event('input', { bubbles: true }));
  }

  /* --- A slider and a box that share one value ----------------------------- */
  each('[data-slider-box]', function (row) {
    var slider = row.querySelector('.slider');
    var box = row.querySelector('.number-input-field');
    slider.addEventListener('input', function () { setNumber(box, Number(slider.value)); });
    box.addEventListener('input', function () {
      if (box.value !== '' && !isNaN(box.value)) slider.value = box.value;
    });
  });

  /* --- Width, height, presets and aspect ratio ------------------------------ */
  each('[data-size]', function (group) {
    var width = group.querySelector('[data-size-width]');
    var height = group.querySelector('[data-size-height]');
    var preset = group.querySelector('[data-size-preset]');
    var lock = group.querySelector('[data-size-lock]');
    var match = group.querySelector('[data-size-match]');
    var step = Number(width.step);
    var min = Number(width.min);
    var max = Number(width.max);
    var ratio = 1;

    function snap(value) { return Math.round(value / step) * step; }
    function locked() { return lock && lock.getAttribute('aria-pressed') === 'true'; }

    function showPreset() {
      var size = width.value + 'x' + height.value;
      var known = Array.prototype.some.call(preset.options, function (option) { return option.value === size; });
      preset.value = known ? size : '';
    }

    function setSize(w, h) {
      ratio = w / h;
      setNumber(width, snap(w));
      setNumber(height, snap(h));
      showPreset();
    }

    /* Moves the other side to follow. If that side reaches a limit, the one
       that was edited gives way, so the ratio holds. */
    function follow(edited, other, otherPerEdited) {
      if (locked()) {
        var wanted = Number(edited.value) * otherPerEdited;
        var allowed = Math.min(max, Math.max(min, wanted));
        setNumber(other, snap(allowed));
        if (allowed !== wanted) setNumber(edited, snap(allowed / otherPerEdited));
      }
      showPreset();
    }

    width.addEventListener('change', function () { follow(width, height, 1 / ratio); });
    height.addEventListener('change', function () { follow(height, width, ratio); });
    preset.addEventListener('change', function () {
      var size = preset.value.split('x').map(Number);
      setSize(size[0], size[1]);
    });

    if (lock) {
      lock.addEventListener('click', function () { ratio = Number(width.value) / Number(height.value); });
    }

    if (match) {
      var input = document.getElementById(match.getAttribute('data-size-match')).closest('[data-image-input]');
      var image = input.querySelector('.image-input-preview');
      match.addEventListener('click', function () {
        var w = image.naturalWidth;
        var h = image.naturalHeight;
        if (!w || !h) return;
        /* Shrinks an image that is over the limit, keeping its shape. */
        var scale = Math.min(1, max / Math.max(w, h));
        setSize(w * scale, h * scale);
      });
      input.addEventListener('imageschange', function (event) { match.disabled = !event.detail.count; });
    }
  });

  /* --- Seed ----------------------------------------------------------------- */
  each('[data-seed]', function (group) {
    var field = group.querySelector('.input');
    group.querySelector('[data-seed-random]').addEventListener('click', function () { field.value = '-1'; });
    group.querySelector('[data-seed-reuse]').addEventListener('click', function () {
      field.value = group.getAttribute('data-last-seed');
    });
  });

  /* --- Image inputs --------------------------------------------------------- */
  /* One image shows as a preview. The Tagger's input can also take several
     files or a folder, which show as a list. */
  each('[data-image-input]', function (root) {
    var zone = root.querySelector('.file-drop');
    var picker = zone.querySelector('input[type="file"]');
    var preview = zone.querySelector('.image-input-preview');
    var prompt = zone.querySelector('.image-input-prompt');
    var promptText = zone.querySelector('[data-image-prompt]');
    var list = root.querySelector('.file-list');
    var output = document.getElementById(root.getAttribute('data-clears'));
    var mode = 'single';
    var images = [{ name: root.getAttribute('data-sample-name'), url: root.getAttribute('data-sample-src') }];

    var PROMPTS = {
      single: ['Drop an image here, or click to browse', 'Choose an image'],
      multiple: ['Drop images here, or click to browse', 'Choose images'],
      folder: ['Click to choose a folder', 'Choose a folder']
    };

    function forget(image) { if (image.file) URL.revokeObjectURL(image.url); }

    function row(image) {
      var item = document.createElement('div');
      item.className = 'file-item';

      if (mode !== 'single') {
        var thumb = document.createElement('img');
        thumb.className = 'image-input-thumb';
        thumb.loading = 'lazy';
        thumb.alt = '';
        thumb.src = image.url;
        item.appendChild(thumb);
      }

      var name = document.createElement('span');
      name.className = 'grow text-truncate';
      name.textContent = image.name;
      item.appendChild(name);

      if (mode === 'single') {
        var size = document.createElement('span');
        size.className = 'text-caption text-muted';
        size.setAttribute('data-image-size', '');
        item.appendChild(size);
      }

      var remove = document.createElement('button');
      remove.type = 'button';
      remove.className = 'button button-icon button-icon-sm';
      remove.setAttribute('aria-label', 'Remove ' + image.name);
      remove.appendChild(UI.icon('close', 'icon-sm'));
      remove.addEventListener('click', function () {
        forget(image);
        images = images.filter(function (other) { return other !== image; });
        changed();
        zone.focus();
      });
      item.appendChild(remove);
      return item;
    }

    function render() {
      var single = mode === 'single' && images.length > 0;
      root.classList.toggle('has-preview', single);
      preview.hidden = !single;
      prompt.hidden = single;
      if (single) preview.src = images[0].url;
      else preview.removeAttribute('src');

      promptText.textContent = PROMPTS[mode][0];
      zone.setAttribute('aria-label', PROMPTS[mode][1]);
      list.textContent = '';
      images.forEach(function (image) { list.appendChild(row(image)); });
      showSize();
      root.dispatchEvent(new CustomEvent('imageschange', { detail: { count: images.length } }));
    }

    function showSize() {
      var size = list.querySelector('[data-image-size]');
      if (size && preview.naturalWidth) size.textContent = preview.naturalWidth + ' × ' + preview.naturalHeight;
    }

    /* The text on the right described the old images. */
    function changed() {
      if (output) output.value = '';
      render();
    }

    function add(files) {
      var added = Array.prototype.filter.call(files, function (file) {
        return file.type.indexOf('image/') === 0;
      }).map(function (file) {
        return { name: file.webkitRelativePath || file.name, url: URL.createObjectURL(file), file: file };
      });
      if (!added.length) {
        if (files.length) UI.toast('No images found');
        return;
      }
      if (mode === 'multiple') {
        images = images.concat(added);
      } else {
        images.forEach(forget);
        if (mode === 'single') added.splice(1).forEach(forget);
        images = added;
      }
      changed();
    }

    preview.addEventListener('load', showSize);
    picker.addEventListener('change', function () {
      add(picker.files);
      picker.value = '';
    });
    zone.addEventListener('drop', function (event) { add(event.dataTransfer.files); });
    zone.addEventListener('keydown', function (event) {
      if (event.target !== zone || (event.key !== 'Enter' && event.key !== ' ')) return;
      event.preventDefault();
      picker.click();
    });

    each('[data-image-mode] .button', function (button) {
      button.addEventListener('click', function () {
        if (button.value === mode) return;
        mode = button.value;
        picker.multiple = mode !== 'single';
        picker.webkitdirectory = mode === 'folder';
        if (mode === 'single' && images.length > 1) {
          images.splice(1).forEach(forget);
          changed();
        } else {
          render();
        }
      });
    }, root);

    render();
  });
})();
