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

  /* --- Tabs ----------------------------------------------------------------- */
  /* A tab at the edge of a narrow screen scrolls fully into view when picked. */
  each('.app-tabs > .tab', function (tab) {
    tab.addEventListener('click', function () { tab.scrollIntoView({ block: 'nearest', inline: 'nearest' }); });
  });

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
      /* Measured on <main>, which every workspace fills, since the model
         tabs show no workspace. */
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

  /* --- LoRA and checkpoint grids, and wildcards ------------------------------- */
  (function () {
    var checkpointBox = document.getElementById('checkpoint');
    var refreshers = [];

    function refresh() { refreshers.forEach(function (run) { run(); }); }

    function titleOf(card) { return card.querySelector('.library-title').textContent; }

    /* --- What is selected --- */
    /* The dropdown in the Models tab holds the checkpoint, so the two always
       agree. */
    function currentCheckpoint() {
      return checkpointBox.querySelector('.listbox-option[aria-selected="true"]').dataset.value;
    }

    function currentBase() {
      var name = currentCheckpoint();
      var base = '';
      each('#panel-checkpoints .library-card', function (card) {
        if (titleOf(card) === name) base = card.dataset.base;
      });
      return base;
    }

    /* A LoRA or a wildcard is selected by its tag in the positive prompt, which
       is where the backend reads it. That is the prompt of txt2img or img2img,
       whichever was open last. */
    var target = { name: 'txt2img', prompt: document.getElementById('txt-prompt') };

    /* "tag" matches any tag of this kind, along with what goes when the tag is
       removed, and captures the name. "add" returns the prompt with a tag for
       the name at its end, and "lead" is what may be left over at the start. */
    function promptKind(tag, lead, add) {
      function names() {
        var found = [];
        target.prompt.value.replace(tag, function (match, name) { found.push(name); });
        return found;
      }

      return {
        selected: names,
        toggle: function (name) {
          var prompt = target.prompt;
          if (names().indexOf(name) > -1) {
            prompt.value = prompt.value.replace(tag, function (match, other) {
              return other === name ? '' : match;
            }).replace(lead, '');
          } else {
            prompt.value = add(prompt.value.replace(/\s+$/, ''), name);
          }
          prompt.dispatchEvent(new Event('input', { bubbles: true }));
        },
        note: function () {
          return ' · ' + (names().length || 'none') + ' in the ' + target.name + ' prompt';
        }
      };
    }

    var KINDS = {
      checkpoints: {
        selected: function () { return [currentCheckpoint()]; },
        toggle: function (name) {
          each('.listbox-option', function (option) {
            if (option.dataset.value === name) option.click();
          }, checkpointBox);
        },
        note: function () { return ''; }
      },
      loras: promptKind(/\s*<lora:([^:>]+)[^>]*>/g, /^\s+/, function (text, name) {
        return (text + ' <lora:' + name + ':1>').replace(/^\s+/, '');
      }),
      /* A line of the file takes the tag's place, so it is set off by commas
         as any other part of the prompt is. */
      wildcards: promptKind(/(?:\s*,)?\s*__(\S+?)__/g, /^[\s,]+/, function (text, name) {
        return text + (!text ? '' : /,$/.test(text) ? ' ' : ', ') + '__' + name + '__';
      })
    };

    [['txt2img', 'panel-txt', 'txt-prompt'], ['img2img', 'panel-img', 'img-prompt']].forEach(function (tab) {
      var panel = document.getElementById(tab[1]);
      var prompt = document.getElementById(tab[2]);
      prompt.addEventListener('input', refresh);
      new MutationObserver(function () {
        if (panel.hidden) return;
        target = { name: tab[0], prompt: prompt };
        refresh();
      }).observe(panel, { attributes: true, attributeFilter: ['hidden'] });
    });
    checkpointBox.querySelector('[data-combobox-value]').addEventListener('change', refresh);

    /* --- A switch that is remembered --- */
    function remember(input, key) {
      try { input.checked = localStorage.getItem(key) === 'true'; } catch (e) {}
      input.addEventListener('change', function () {
        try { localStorage.setItem(key, input.checked); } catch (e) {}
      });
    }

    /* "ink wash" finds ink_wash_xl. */
    function words(text) { return text.toLowerCase().split(/[\s_.-]+/).filter(Boolean); }

    each('[data-library]', function (root) {
      var key = root.getAttribute('data-library');
      var noun = root.getAttribute('data-noun');
      var kind = KINDS[key];
      var search = root.querySelector('[data-library-search]');
      var works = root.querySelector('[data-library-works]');
      var showFolders = root.querySelector('[data-library-show-folders]');
      var status = root.querySelector('.library-status');
      var nav = root.querySelector('.library-folders');
      var grid = root.querySelector('.library-grid');
      var empty = root.querySelector('.library-empty');
      var cards = Array.prototype.slice.call(root.querySelectorAll('.library-card'));
      var folders = [];
      var folder = '';

      /* A folder holds what is in its subfolders too. */
      function inside(path, parent) { return !parent || path === parent || path.indexOf(parent + '/') === 0; }

      /* --- The folder list --- */
      function folderRow(path, label, iconName) {
        var item = document.createElement('li');
        var row = document.createElement('div');
        row.className = 'library-folder';

        var button = document.createElement('button');
        button.type = 'button';
        button.className = 'tree-leaf';
        button.appendChild(UI.icon(iconName, 'icon-sm'));
        var name = document.createElement('span');
        name.className = 'grow text-truncate';
        name.textContent = label;
        button.appendChild(name);
        var count = document.createElement('span');
        count.className = 'text-caption text-muted';
        button.appendChild(count);
        button.addEventListener('click', function () {
          folder = path;
          show();
          grid.scrollTop = 0;
        });

        row.appendChild(button);
        item.appendChild(row);
        folders.push({ path: path, button: button, count: count });
        return item;
      }

      function addFold(item, list, path, label) {
        var fold = document.createElement('button');
        fold.type = 'button';
        fold.className = 'button button-icon button-icon-sm library-fold';
        fold.setAttribute('aria-label', 'Subfolders of ' + label);
        fold.setAttribute('aria-expanded', 'true');
        fold.appendChild(UI.icon('chevron_right', 'icon-sm'));
        fold.addEventListener('click', function () {
          list.hidden = !list.hidden;
          fold.setAttribute('aria-expanded', String(!list.hidden));
          /* The open folder would be out of sight. */
          if (list.hidden && folder !== path && inside(folder, path)) {
            folder = path;
            show();
          }
        });
        item.firstChild.insertBefore(fold, item.firstChild.firstChild);
      }

      (function buildFolders() {
        var tree = {};
        cards.forEach(function (card) {
          card.dataset.folder.split('/').filter(Boolean).reduce(function (level, name) {
            return level[name] || (level[name] = {});
          }, tree);
        });

        function build(level, parent) {
          var list = document.createElement('ul');
          Object.keys(level).sort().forEach(function (name) {
            var path = parent ? parent + '/' + name : name;
            var item = folderRow(path, name, 'folder');
            if (Object.keys(level[name]).length) {
              var inner = build(level[name], path);
              addFold(item, inner, path, name);
              item.appendChild(inner);
            }
            list.appendChild(item);
          });
          return list;
        }

        var list = build(tree, '');
        list.className = 'tree';
        list.insertBefore(folderRow('', 'All folders', 'grid_view'), list.firstChild);
        nav.appendChild(list);
      })();

      /* --- What shows --- */
      function show() {
        var base = currentBase();
        var wanted = words(search.value);
        var selected = kind.selected();
        /* Everything but the folder, so the folder counts show where the
           matches are. */
        var matches = cards.filter(function (card) {
          var title = words(titleOf(card)).join(' ');
          return wanted.every(function (word) { return title.indexOf(word) > -1; }) &&
            /* One with no known base model might work, so it stays. */
            (!works.checked || !base || !card.dataset.base || card.dataset.base === base);
        });
        var shown = matches.filter(function (card) { return inside(card.dataset.folder, folder); });

        cards.forEach(function (card) {
          card.hidden = shown.indexOf(card) < 0;
          card.setAttribute('aria-pressed', String(selected.indexOf(titleOf(card)) > -1));
        });
        folders.forEach(function (entry) {
          var count = matches.filter(function (card) { return inside(card.dataset.folder, entry.path); }).length;
          entry.count.textContent = count;
          entry.button.classList.toggle('is-empty', !count && entry.path !== folder);
          entry.button.setAttribute('aria-pressed', String(entry.path === folder));
        });

        each('[data-checkpoint-name]', function (label) { label.textContent = currentCheckpoint(); }, root);
        nav.hidden = !showFolders.checked;
        grid.hidden = !shown.length;
        empty.hidden = shown.length > 0;
        var text = (shown.length < cards.length ? shown.length + ' of ' : '') +
          cards.length + ' ' + noun + (cards.length === 1 ? '' : 's') + kind.note();
        if (status.textContent !== text) status.textContent = text;
      }

      cards.forEach(function (card) {
        var title = titleOf(card);
        card.title = (card.dataset.folder ? card.dataset.folder + '/' : '') + title;
        card.addEventListener('click', function () { kind.toggle(title); });
      });
      remember(works, 'generator-' + key + '-works');
      remember(showFolders, 'generator-' + key + '-folders');
      search.addEventListener('input', show);
      works.addEventListener('change', show);
      showFolders.addEventListener('change', function () {
        /* With the list gone, nothing would say that a folder is open. */
        if (!showFolders.checked) folder = '';
        show();
      });
      root.querySelector('[data-library-clear]').addEventListener('click', function () {
        search.value = '';
        folder = '';
        if (works.checked) works.click();
        show();
        search.focus();
      });

      refreshers.push(show);
      show();
    });

    /* --- Wildcards: a tree of text files, and an editor for the open one --- */
    (function () {
      var root = document.getElementById('panel-wildcards');
      var search = root.querySelector('[data-wildcard-search]');
      var status = root.querySelector('.library-status');
      var nav = root.querySelector('.library-folders');
      var none = root.querySelector('[data-wildcard-none]');
      var blank = root.querySelector('[data-wildcard-blank]');
      var editor = root.querySelector('.wildcard-editor');
      var title = root.querySelector('[data-wildcard-title]');
      var about = root.querySelector('[data-wildcard-about]');
      var toggle = root.querySelector('[data-wildcard-toggle]');
      var save = root.querySelector('[data-wildcard-save]');
      var area = root.querySelector('.wildcard-text');
      var files = [];
      var folders = [];
      var current = null;
      var searching = false;

      /* "text" is what the editor holds. It is kept for each file, so opening
         another file loses nothing that is not saved yet. */
      each('[data-wildcard]', function (source) {
        var path = source.getAttribute('data-wildcard');
        files.push({ path: path, name: path.split('/').pop(), saved: source.textContent, text: source.textContent });
      }, root);

      function changed(file) { return file.text !== file.saved; }

      /* A line break at the very end does not start another line. */
      function lineCount(text) { return text ? text.replace(/\n$/, '').split('\n').length : 0; }

      function label(text) {
        var span = document.createElement('span');
        span.className = 'grow text-truncate';
        span.textContent = text;
        return span;
      }

      /* --- The tree --- */
      function fileRow(file) {
        var item = document.createElement('li');
        var button = document.createElement('button');
        button.type = 'button';
        button.className = 'tree-leaf wildcard-file';
        button.title = file.path + '.txt';
        button.appendChild(UI.icon('description', 'icon-sm'));
        button.appendChild(label(file.name + '.txt'));

        file.unsavedMark = document.createElement('span');
        file.unsavedMark.className = 'wildcard-unsaved';
        file.unsavedMark.setAttribute('role', 'img');
        file.unsavedMark.setAttribute('aria-label', 'Unsaved changes');
        button.appendChild(file.unsavedMark);

        file.promptMark = UI.icon('check', 'icon-sm');
        file.promptMark.removeAttribute('aria-hidden');
        file.promptMark.setAttribute('role', 'img');
        file.promptMark.setAttribute('aria-label', 'In the prompt');
        button.appendChild(file.promptMark);

        button.addEventListener('click', function () { open(file); });
        item.appendChild(button);
        file.item = item;
        file.button = button;
        return item;
      }

      function folderRow(name, level) {
        var item = document.createElement('li');
        var details = document.createElement('details');
        details.className = 'tree-item';
        var summary = document.createElement('summary');
        summary.appendChild(UI.icon('folder', 'icon-sm'));
        summary.appendChild(label(name));
        var count = document.createElement('span');
        count.className = 'text-caption text-muted';
        summary.appendChild(count);
        details.appendChild(summary);
        details.appendChild(build(level));
        item.appendChild(details);
        folders.push({ item: item, details: details, count: count, files: level.all });
        return item;
      }

      /* Folders first, then files, each in order of name. */
      function build(level) {
        var list = document.createElement('ul');
        Object.keys(level.folders).sort().forEach(function (name) {
          list.appendChild(folderRow(name, level.folders[name]));
        });
        level.files.sort(function (a, b) { return a.name.localeCompare(b.name); }).forEach(function (file) {
          list.appendChild(fileRow(file));
        });
        return list;
      }

      (function () {
        function newLevel() { return { folders: {}, files: [], all: [] }; }
        var top = newLevel();
        files.forEach(function (file) {
          var level = top;
          file.path.split('/').slice(0, -1).forEach(function (name) {
            level = level.folders[name] || (level.folders[name] = newLevel());
            level.all.push(file);
          });
          level.files.push(file);
        });
        var tree = build(top);
        tree.className = 'tree';
        nav.insertBefore(tree, none);
      })();

      /* --- What shows --- */
      function show() {
        var wanted = words(search.value);
        var selected = KINDS.wildcards.selected();
        /* The path is searched, so a folder's name finds its files. */
        var shown = files.filter(function (file) {
          var path = words(file.path.replace(/\//g, ' ')).join(' ');
          return wanted.every(function (word) { return path.indexOf(word) > -1; });
        });

        files.forEach(function (file) {
          file.item.hidden = shown.indexOf(file) < 0;
          file.unsavedMark.hidden = !changed(file);
          file.promptMark.style.display = selected.indexOf(file.path) > -1 ? '' : 'none';
          file.button.setAttribute('aria-current', String(file === current));
        });
        folders.forEach(function (folder) {
          var count = folder.files.filter(function (file) { return !file.item.hidden; }).length;
          folder.item.hidden = !count;
          folder.count.textContent = count;
        });
        none.hidden = shown.length > 0;

        var unsaved = files.filter(changed).length;
        var text = (shown.length < files.length ? shown.length + ' of ' : '') +
          files.length + ' wildcard' + (files.length === 1 ? '' : 's') + KINDS.wildcards.note() +
          (unsaved ? ' · ' + unsaved + ' unsaved' : '');
        if (status.textContent !== text) status.textContent = text;

        if (!current) return;
        var added = selected.indexOf(current.path) > -1;
        toggle.querySelector('span').textContent = added ? 'Remove from prompt' : 'Add to prompt';
        UI.setIcon(toggle.querySelector('.icon'), added ? 'remove' : 'add');
        save.disabled = !changed(current);
        var count = lineCount(current.text);
        about.textContent = [
          current.path.split('/').slice(0, -1).join('/'),
          count.toLocaleString() + (count === 1 ? ' line' : ' lines'),
          changed(current) ? 'unsaved changes' : ''
        ].filter(Boolean).join(' · ');
      }

      /* --- The editor --- */
      function open(file) {
        if (file !== current) {
          current = file;
          title.textContent = file.name + '.txt';
          area.value = file.text;
          area.setSelectionRange(0, 0);
          area.scrollTop = area.scrollLeft = 0;
          blank.hidden = true;
          editor.hidden = false;
          show();
        }
        /* On a narrow screen the editor is below the tree. */
        editor.scrollIntoView({ block: 'nearest' });
      }

      /* MOCKUP: this is where the file gets written. For now a saved file lasts
         until the page is reloaded. */
      function saveCurrent() {
        if (!current || !changed(current)) return;
        current.saved = current.text;
        show();
      }

      area.addEventListener('input', function () {
        current.text = area.value;
        show();
      });
      save.addEventListener('click', saveCurrent);
      toggle.addEventListener('click', function () { KINDS.wildcards.toggle(current.path); });
      root.addEventListener('keydown', function (event) {
        if (!(event.ctrlKey || event.metaKey) || event.shiftKey || event.altKey || event.key.toLowerCase() !== 's') return;
        event.preventDefault();
        saveCurrent();
      });
      window.addEventListener('beforeunload', function (event) {
        if (files.some(changed)) event.preventDefault();
      });

      /* A search opens the folders that hold a match. Clearing it puts them
         back as they were. */
      search.addEventListener('input', function () {
        var now = words(search.value).length > 0;
        if (now && !searching) folders.forEach(function (folder) { folder.wasOpen = folder.details.open; });
        if (now || searching) {
          folders.forEach(function (folder) { folder.details.open = now || folder.wasOpen; });
        }
        searching = now;
        show();
      });

      refreshers.push(show);
      show();
    })();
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
