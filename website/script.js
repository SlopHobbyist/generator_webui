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

  /* --- Dropdowns ------------------------------------------------------------ */
  /* The kit's combobox opens from its arrow. These also open from anywhere on
     the field, as a select does. */
  each('[data-combobox]:not([data-multiple])', function (box) {
    var input = box.querySelector('.input');
    var toggle = box.querySelector('.combobox-toggle');

    function isOpen() { return box.dataset.open === 'true'; }

    input.addEventListener('click', function () {
      if (isOpen() && !input.readOnly) return;
      toggle.click();
      /* Typing then replaces the value instead of adding to it. */
      if (!input.readOnly) input.select();
    });
    /* Runs ahead of the kit's own handler. */
    box.addEventListener('keydown', function (event) {
      if (isOpen()) {
        if (event.key === ' ' && input.readOnly) {
          event.preventDefault();
          var active = box.querySelector('.listbox-option.is-active');
          if (active) active.click();
        }
      } else if (event.key === 'Enter' || (event.key === ' ' && input.readOnly)) {
        event.preventDefault();
        event.stopPropagation();
        toggle.click();
      } else if (event.key === 'Escape') {
        /* The kit would blank the field until it loses focus. */
        event.stopPropagation();
      }
    }, true);
  });

  /* A list that opens past the end of its pane is scrolled into view. */
  each('[data-combobox]', function (box) {
    var wasOpen = false;
    new MutationObserver(function () {
      var open = box.dataset.open === 'true';
      if (open && !wasOpen) box.querySelector('.combobox-popup').scrollIntoView({ block: 'nearest' });
      wasOpen = open;
    }).observe(box, { attributes: true, attributeFilter: ['data-open'] });
  });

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
    var presetValue = preset.querySelector('[data-combobox-value]');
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
      var label = '';
      each('.listbox-option', function (option) {
        var match = option.dataset.value === size;
        option.setAttribute('aria-selected', String(match));
        if (match) label = option.dataset.label;
      }, preset);
      /* With no match, the field's placeholder reads "Custom". */
      preset.querySelector('.input').value = label;
      presetValue.value = label ? size : '';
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
    presetValue.addEventListener('change', function () {
      var size = presetValue.value.split('x').map(Number);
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

  /* --- The divider between the panes ----------------------------------------- */
  /* One position for every tab, as a share of the window, so it holds when the
     window changes size. Double-click puts it back. */
  (function () {
    var STORE = 'generator-split';
    var KEY_STEP = 2;
    var root = document.documentElement;
    var dividers = [];

    /* What the stylesheet lets the controls' share be, for this window. */
    function limits() {
      var style = getComputedStyle(root);
      /* Measured on <main>, which every workspace fills, since the Models tab
         shows no workspace. */
      var box = getComputedStyle(document.querySelector('.workspace'));
      var width = document.getElementById('main').clientWidth - parseFloat(box.paddingLeft) - parseFloat(box.paddingRight);
      var gap = parseFloat(style.getPropertyValue('--space-5'));
      return {
        width: width,
        min: parseFloat(style.getPropertyValue('--controls-min')) / width * 100,
        max: (width - gap - parseFloat(style.getPropertyValue('--output-min'))) / width * 100
      };
    }

    function current(limit) {
      var split = parseFloat(getComputedStyle(root).getPropertyValue('--split'));
      return Math.min(limit.max, Math.max(limit.min, split));
    }

    function announce() {
      var limit = limits();
      dividers.forEach(function (divider) {
        divider.setAttribute('aria-valuemin', Math.round(limit.min));
        divider.setAttribute('aria-valuemax', Math.round(limit.max));
        divider.setAttribute('aria-valuenow', Math.round(current(limit)));
      });
    }

    function move(split) {
      var limit = limits();
      root.style.setProperty('--split', Math.min(limit.max, Math.max(limit.min, split)).toFixed(2) + '%');
      announce();
    }

    function save() {
      try { localStorage.setItem(STORE, parseFloat(root.style.getPropertyValue('--split'))); } catch (e) {}
    }

    function reset() {
      root.style.removeProperty('--split');
      try { localStorage.removeItem(STORE); } catch (e) {}
      announce();
    }

    each('.workspace', function (workspace) {
      var divider = document.createElement('div');
      divider.className = 'workspace-divider';
      divider.tabIndex = 0;
      divider.title = 'Drag to resize, double-click to reset';
      divider.setAttribute('role', 'separator');
      divider.setAttribute('aria-orientation', 'vertical');
      divider.setAttribute('aria-label', 'Resize panes');
      workspace.insertBefore(divider, workspace.querySelector('.workspace-output'));
      dividers.push(divider);

      var drag = null;

      divider.addEventListener('pointerdown', function (event) {
        if (event.button !== 0) return;
        event.preventDefault();
        divider.focus({ preventScroll: true });
        divider.setPointerCapture(event.pointerId);
        drag = { x: event.clientX, split: current(limits()), moved: false };
        divider.classList.add('is-dragging');
        root.classList.add('is-resizing');
      });
      divider.addEventListener('pointermove', function (event) {
        if (!drag || (!drag.moved && event.clientX === drag.x)) return;
        drag.moved = true;
        move(drag.split + (event.clientX - drag.x) / limits().width * 100);
      });
      /* Fires however the drag ends: let go, canceled or interrupted. */
      divider.addEventListener('lostpointercapture', function () {
        if (drag && drag.moved) save();
        drag = null;
        divider.classList.remove('is-dragging');
        root.classList.remove('is-resizing');
      });
      divider.addEventListener('dblclick', reset);
      divider.addEventListener('keydown', function (event) {
        var limit = limits();
        var to = {
          ArrowLeft: current(limit) - KEY_STEP,
          ArrowRight: current(limit) + KEY_STEP,
          Home: limit.min,
          End: limit.max
        }[event.key];
        if (to === undefined) return;
        event.preventDefault();
        move(to);
        save();
      });
    });

    window.addEventListener('resize', announce);
    announce();
  })();

  /* --- Seed ----------------------------------------------------------------- */
  each('[data-seed]', function (group) {
    var field = group.querySelector('.input');
    group.querySelector('[data-seed-random]').addEventListener('click', function () { field.value = '-1'; });
    group.querySelector('[data-seed-reuse]').addEventListener('click', function () {
      field.value = group.getAttribute('data-last-seed');
    });
  });

  /* --- Image viewer --------------------------------------------------------- */
  (function () {
    var viewer = document.querySelector('.lightbox');
    var image = viewer.querySelector('[data-lightbox-image]');
    var seed = viewer.querySelector('[data-lightbox-caption]');
    var download = viewer.querySelector('[data-viewer-download]');

    /* Goes to the Seed box of the tab the viewer was opened from. */
    seed.addEventListener('click', function () {
      var value = /\d+/.exec(seed.textContent)[0];
      document.querySelector('.tab-panel:not([hidden]) [data-seed] .input').value = value;
      UI.toast('Seed set to ' + value);
    });

    /* Links to the image file itself, since the metadata is stored inside it.
       Redrawing the image to save it would lose that. */
    new MutationObserver(function () { download.href = image.src; })
      .observe(image, { attributes: true, attributeFilter: ['src'] });

    /* A click on the blank space around the image closes the viewer. */
    viewer.addEventListener('click', function (event) {
      if (event.target.closest('img, button, a')) return;
      viewer.querySelector('[data-lightbox-close]').click();
    });
  })();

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
