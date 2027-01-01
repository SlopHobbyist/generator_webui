/* Page behavior. It loads after the Wavefront script, which has already turned
   each number input into a stepper by the time this runs, and after forge.js
   and files.js, which talk to the two servers. */
(function () {
  'use strict';

  function each(selector, run, root) {
    Array.prototype.forEach.call((root || document).querySelectorAll(selector), run);
  }

  /* Splits a name for searching, so that "ink wash" finds ink_wash_xl. */
  function words(text) { return text.toLowerCase().split(/[\s_.-]+/).filter(Boolean); }

  /* Writes a number the way the field's step prints it, within its limits.
     "input" has the kit refresh its step buttons. "change" is left out, since
     that is what the size fields listen to. */
  function setNumber(field, value) {
    var places = (String(field.step).split('.')[1] || '').length;
    var next = Math.min(Number(field.max), Math.max(Number(field.min), value));
    field.value = next.toFixed(places);
    field.dispatchEvent(new Event('input', { bubbles: true }));
  }

  function fail(error) { UI.toast(error.message, { variant: 'danger', duration: 8000 }); }

  /* Runs something that takes a while, with its button showing that. */
  async function busy(button, work) {
    button.disabled = true;
    button.classList.add('is-loading');
    try {
      await work();
    } catch (error) {
      fail(error);
    }
    button.disabled = false;
    button.classList.remove('is-loading');
  }

  /* Keeps a switch as the visitor left it. Until they touch it, it is as the
     markup has it. */
  function remember(input, key) {
    var saved = null;
    try { saved = localStorage.getItem(key); } catch (e) {}
    input.checked = saved === null ? input.defaultChecked : saved === 'true';
    input.addEventListener('change', function () {
      try { localStorage.setItem(key, input.checked); } catch (e) {}
    });
  }

  /* --- Tabs ----------------------------------------------------------------- */
  /* A tab at the edge of a narrow screen scrolls fully into view when picked. */
  each('.app-tabs > .tab', function (tab) {
    tab.addEventListener('click', function () { tab.scrollIntoView({ block: 'nearest', inline: 'nearest' }); });
  });

  /* --- Dropdowns ------------------------------------------------------------ */
  function wireDropdown(box) {
    var input = box.querySelector('.input');
    var toggle = box.querySelector('.combobox-toggle');

    function isOpen() { return box.dataset.open === 'true'; }

    /* A list that opens past the end of its pane is scrolled into view. */
    var wasOpen = false;
    new MutationObserver(function () {
      if (isOpen() && !wasOpen) box.querySelector('.combobox-popup').scrollIntoView({ block: 'nearest' });
      wasOpen = isOpen();
    }).observe(box, { attributes: true, attributeFilter: ['data-open'] });

    if (box.hasAttribute('data-multiple')) return;

    /* The kit's combobox opens from its arrow. These also open from anywhere on
       the field, as a select does. */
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
  }
  each('[data-combobox]', wireDropdown);

  /* The values picked in a dropdown. */
  function chosen(id) {
    return Array.prototype.map.call(
      document.getElementById(id).querySelectorAll('.listbox-option[aria-selected="true"]'),
      function (option) { return option.dataset.value; }
    );
  }

  /* Gives a dropdown a new list, with "picked" selected in it. The kit reads
     the options once, when it sets a dropdown up, so this puts a copy in its
     place that the kit has not seen. Look a dropdown up by its id each time. */
  function fillDropdown(id, options, picked) {
    var old = document.getElementById(id);
    var box = old.cloneNode(true);
    var list = box.querySelector('.listbox');
    Object.keys(box.dataset).forEach(function (key) {
      if (key.indexOf('bound') === 0) delete box.dataset[key];
    });
    list.textContent = '';
    options.forEach(function (entry) {
      var option = document.createElement('li');
      option.className = 'listbox-option';
      option.dataset.value = entry.value;
      option.setAttribute('aria-selected', String(picked.indexOf(entry.value) > -1));
      var title = document.createElement('span');
      title.className = 'listbox-option-title';
      title.textContent = entry.label;
      option.append(title, UI.icon('check', 'icon-sm listbox-option-check'));
      list.appendChild(option);
    });
    box.querySelector('.input').value = '';
    old.replaceWith(box);
    UI.init(box.parentNode);
    wireDropdown(box);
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

  /* --- Hires. fix ------------------------------------------------------------ */
  /* Its settings open when it is switched on, and fold away when it is not in
     use. They can still be opened and closed by themselves. */
  each('.hires', function (section) {
    var toggle = section.querySelector('[role="switch"]');
    toggle.addEventListener('change', function () { section.querySelector('details').open = toggle.checked; });
  });

  /* The Settings tab can hide it, and then it is not used even if it is on. */
  (function () {
    var show = document.getElementById('show-hires');
    function apply() { each('.hires', function (section) { section.hidden = !show.checked; }); }
    remember(show, 'generator-show-hires');
    show.addEventListener('change', apply);
    apply();
  })();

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

    /* For a size that comes from elsewhere on the page. */
    group.addEventListener('sizeset', function (event) { setSize(event.detail.width, event.detail.height); });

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

  /* --- The dividers between panes --------------------------------------------- */
  /* Each size is a custom property that the stylesheet reads, and is remembered.
     Double-click puts it back. */
  (function () {
    var root = document.documentElement;
    var main = document.getElementById('main');

    function token(name) { return parseFloat(getComputedStyle(root).getPropertyValue(name)); }

    /* The room inside a tab's padding. Measured on <main>, which every tab
       fills, since a tab that is not open has no width. */
    function roomIn(tab) {
      var box = getComputedStyle(tab);
      return main.clientWidth - parseFloat(box.paddingLeft) - parseFloat(box.paddingRight);
    }

    /* A size that can be dragged:
         holder, name   the element with the custom property, and its name
         unit, step     its unit, and how far an arrow key goes
         store          where it is remembered
         limits         returns what the stylesheet lets it be, for this window,
                        and how many pixels one unit is
       Returns a function that puts a divider for it before an element. */
    function resizable(size) {
      var dividers = [];

      function current(limit) {
        var value = parseFloat(getComputedStyle(size.holder).getPropertyValue(size.name));
        return Math.min(limit.max, Math.max(limit.min, value));
      }

      function announce() {
        var limit = size.limits();
        dividers.forEach(function (divider) {
          divider.setAttribute('aria-valuemin', Math.round(limit.min));
          divider.setAttribute('aria-valuemax', Math.round(limit.max));
          divider.setAttribute('aria-valuenow', Math.round(current(limit)));
        });
      }

      function move(value) {
        var limit = size.limits();
        size.holder.style.setProperty(size.name, Math.min(limit.max, Math.max(limit.min, value)).toFixed(2) + size.unit);
        announce();
      }

      function save() {
        try { localStorage.setItem(size.store, parseFloat(size.holder.style.getPropertyValue(size.name))); } catch (e) {}
      }

      function reset() {
        size.holder.style.removeProperty(size.name);
        try { localStorage.removeItem(size.store); } catch (e) {}
        announce();
      }

      window.addEventListener('resize', announce);

      return function (next, label) {
        var divider = document.createElement('div');
        divider.className = 'pane-divider';
        divider.tabIndex = 0;
        divider.title = 'Drag to resize, double-click to reset';
        divider.setAttribute('role', 'separator');
        divider.setAttribute('aria-orientation', 'vertical');
        divider.setAttribute('aria-label', label);
        next.parentNode.insertBefore(divider, next);
        dividers.push(divider);

        var drag = null;

        divider.addEventListener('pointerdown', function (event) {
          if (event.button !== 0) return;
          event.preventDefault();
          divider.focus({ preventScroll: true });
          divider.setPointerCapture(event.pointerId);
          drag = { x: event.clientX, from: current(size.limits()), moved: false };
          divider.classList.add('is-dragging');
          root.classList.add('is-resizing');
        });
        divider.addEventListener('pointermove', function (event) {
          if (!drag || (!drag.moved && event.clientX === drag.x)) return;
          drag.moved = true;
          move(drag.from + (event.clientX - drag.x) / size.limits().pixels);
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
          var limit = size.limits();
          var to = {
            ArrowLeft: current(limit) - size.step,
            ArrowRight: current(limit) + size.step,
            Home: limit.min,
            End: limit.max
          }[event.key];
          if (to === undefined) return;
          event.preventDefault();
          move(to);
          save();
        });
        announce();
      };
    }

    /* Controls and output: one position for every tab, as a share of the
       window, so it holds when the window changes size. */
    var divideWorkspace = resizable({
      holder: root,
      name: '--split',
      unit: '%',
      step: 2,
      store: 'generator-split',
      limits: function () {
        var width = roomIn(document.querySelector('.workspace'));
        return {
          min: token('--controls-min') / width * 100,
          max: (width - token('--space-2') - token('--output-min')) / width * 100,
          pixels: width / 100
        };
      }
    });
    each('.workspace-output', function (output) { divideWorkspace(output, 'Resize panes'); });

    /* Folder lists: a width for each tab, since their names differ in length. */
    each('.library', function (library) {
      var folders = library.querySelector('.library-folders');
      if (!folders) return;
      var store = 'generator-' + library.id.replace('panel-', '') + '-folders-width';
      try {
        var width = parseFloat(localStorage.getItem(store));
        if (width) library.style.setProperty('--folders', width + 'px');
      } catch (e) {}

      resizable({
        holder: library,
        name: '--folders',
        unit: 'px',
        step: 16,
        store: store,
        limits: function () {
          return {
            min: token('--folders-min'),
            max: roomIn(library) - token('--space-2') - token('--folders-rest-min'),
            pixels: 1
          };
        }
      })(folders.nextElementSibling, 'Resize folder list');
    });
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
  /* "files" has the file name for each image address. */
  function makeViewer(files) {
    var viewer = document.getElementById('viewer').content.firstElementChild.cloneNode(true);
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
    new MutationObserver(function () {
      download.href = image.src;
      download.download = files[image.src] || '';
    }).observe(image, { attributes: true, attributeFilter: ['src'] });

    /* A click on the blank space around the image closes the viewer. */
    viewer.addEventListener('click', function (event) {
      if (event.target.closest('img, button, a')) return;
      viewer.querySelector('[data-lightbox-close]').click();
    });
    return viewer;
  }

  /* --- LoRA and checkpoint grids, and wildcards ------------------------------- */
  /* Each grid's function for putting a new list in it, and the same for the
     tree of wildcards. */
  var fillLibrary = {};
  /* Functions that have Forge look at its folders again, then fill the grid. */
  var refreshLibrary = {};
  /* The names of all wildcards, for completion. */
  var wildcardNames = [];
  (function () {
    var refreshers = [];

    function refresh() { refreshers.forEach(function (run) { run(); }); }

    function titleOf(card) { return card.querySelector('.library-title').textContent; }

    /* --- What is selected --- */
    /* The dropdown in the Settings tab holds the checkpoint, so the two always
       agree. */
    function currentCheckpoint() { return chosen('checkpoint')[0] || ''; }

    function checkpointCard() {
      var name = currentCheckpoint();
      return Array.prototype.filter.call(document.querySelectorAll('#panel-checkpoints .library-card'), function (card) {
        return card.dataset.name === name;
      })[0];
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
          }, document.getElementById('checkpoint'));
        },
        note: function () { return ''; }
      },
      loras: promptKind(/\s*<lora:([^:>]+)[^>]*>/g, /^\s+/, function (text, name) {
        return (text + ' <lora:' + name + ':1>').replace(/^\s+/, '');
      }),
      /* A line of the file takes the tag's place, so it is set off by commas
         as any other part of the prompt is. */
      wildcards: promptKind(/(?:\s*,)?\s*__([^\n,(){}$#]+?)__/g, /^[\s,]+/, function (text, name) {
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
    /* Heard from the panel, since the dropdown is replaced when it is filled. */
    document.getElementById('panel-models').addEventListener('change', refresh);

    /* At the top of the page. */
    refreshers.push(function () {
      document.querySelector('[data-title]').textContent =
        (currentCheckpoint() || '').split(/[\\/]/).pop().replace(/\.[^.]+$/, '');
    });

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
      var cards = [];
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

      function buildFolders() {
        var tree = {};
        folders = [];
        nav.textContent = '';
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
        if (!folders.some(function (entry) { return entry.path === folder; })) folder = '';
      }

      /* --- The cards --- */
      /* Asked for once the card is on screen. */
      var previews = new IntersectionObserver(function (entries) {
        entries.forEach(function (entry) {
          if (!entry.isIntersecting) return;
          previews.unobserve(entry.target);
          addPreview(entry.target);
        });
      });

      async function addPreview(card) {
        var url = await Forge.preview(root.getAttribute('data-page'), card.dataset.name).catch(function () {});
        if (!url) return;
        var image = document.createElement('img');
        image.alt = '';
        image.addEventListener('load', function () {
          card.querySelector('.library-preview > .icon-lg').replaceWith(image);
        });
        image.src = url;
      }

      function makeCard(item) {
        var card = document.createElement('button');
        card.type = 'button';
        card.className = 'card card-interactive library-card';
        card.dataset.name = item.name;
        card.dataset.folder = item.folder;
        card.dataset.base = item.base;
        card.title = (item.folder ? item.folder + '/' : '') + item.title;

        var frame = document.createElement('span');
        frame.className = 'library-preview';
        frame.append(UI.icon('image', 'icon-lg'), UI.icon('check', 'icon-sm library-check'));
        var title = document.createElement('span');
        title.className = 'library-title';
        title.textContent = item.title;
        card.append(frame, title);

        card.addEventListener('click', function () { kind.toggle(item.name); });
        previews.observe(card);
        return card;
      }

      /* A folder that holds one model in all is not worth a row, so the model
         goes in the folder above. The card's tooltip keeps the full path. */
      function skipSingles() {
        var counts = new Map();
        /* "a", "a/b" and "a/b/c" for a card in a/b/c. */
        function paths(card) {
          return card.dataset.folder.split('/').filter(Boolean).map(function (name, index, names) {
            return names.slice(0, index + 1).join('/');
          });
        }
        cards.forEach(function (card) {
          paths(card).forEach(function (path) { counts.set(path, (counts.get(path) || 0) + 1); });
        });
        cards.forEach(function (card) {
          card.dataset.folder = paths(card).filter(function (path) { return counts.get(path) > 1; }).pop() || '';
        });
      }

      fillLibrary[key] = function (items) {
        previews.disconnect();
        cards = items.map(makeCard);
        skipSingles();
        grid.replaceChildren.apply(grid, cards);
        buildFolders();
        refresh();
      };

      /* --- What shows --- */
      function show() {
        var checkpoint = checkpointCard();
        var base = checkpoint ? checkpoint.dataset.base : '';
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
          card.setAttribute('aria-pressed', String(selected.indexOf(card.dataset.name) > -1));
        });
        folders.forEach(function (entry) {
          var count = matches.filter(function (card) { return inside(card.dataset.folder, entry.path); }).length;
          entry.count.textContent = count;
          entry.button.classList.toggle('is-empty', !count && entry.path !== folder);
          entry.button.setAttribute('aria-pressed', String(entry.path === folder));
        });

        /* With no known base model there is nothing to compare. */
        works.closest('.switch').hidden = !base;
        each('[data-checkpoint-name]', function (label) {
          label.textContent = checkpoint ? titleOf(checkpoint) : '';
        }, root);
        nav.hidden = !showFolders.checked;
        grid.hidden = !shown.length;
        empty.hidden = shown.length > 0;
        var text = (shown.length < cards.length ? shown.length + ' of ' : '') +
          cards.length + ' ' + noun + (cards.length === 1 ? '' : 's') + kind.note();
        if (status.textContent !== text) status.textContent = text;
      }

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
      /* "text" is what the editor holds. It is kept for each file, so opening
         another file loses nothing that is not saved yet. A file is read when it
         is opened, and "version" is what was read. */
      var files = [];
      var folders = [];
      var current = null;
      var searching = false;
      var tree = null;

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

      function folderRow(name, level, path) {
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
        details.appendChild(build(level, path));
        item.appendChild(details);
        folders.push({ path: path, item: item, details: details, count: count, files: level.all });
        return item;
      }

      /* Folders first, then files, each in order of name. */
      function build(level, parent) {
        var list = document.createElement('ul');
        Object.keys(level.folders).sort().forEach(function (name) {
          list.appendChild(folderRow(name, level.folders[name], parent + name + '/'));
        });
        level.files.sort(function (a, b) { return a.name.localeCompare(b.name); }).forEach(function (file) {
          list.appendChild(fileRow(file));
        });
        return list;
      }

      function buildTree() {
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
        var open = folders.filter(function (folder) { return folder.details.open; })
          .map(function (folder) { return folder.path; });
        folders = [];
        if (tree) tree.remove();
        tree = build(top, '');
        tree.className = 'tree';
        nav.insertBefore(tree, none);
        folders.forEach(function (folder) { folder.details.open = open.indexOf(folder.path) > -1; });
      }

      fillLibrary.wildcards = function (paths) {
        var old = {};
        files.forEach(function (file) { old[file.path] = file; });
        /* A file with unsaved changes stays, even if it is gone from the disk. */
        files.filter(changed).forEach(function (file) {
          if (paths.indexOf(file.path) < 0) paths.push(file.path);
        });
        files = paths.map(function (path) {
          return old[path] || { path: path, name: path.split('/').pop(), saved: '', text: '', version: null };
        });
        buildTree();
        if (current && files.indexOf(current) < 0) {
          current = null;
          editor.hidden = true;
          blank.hidden = false;
        }
        if (searching) folders.forEach(function (folder) { folder.details.open = true; });
        refresh();
        if (current && !changed(current)) readCurrent();
      };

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
          current.version ? count.toLocaleString() + (count === 1 ? ' line' : ' lines') : 'not read yet',
          changed(current) ? 'unsaved changes' : ''
        ].filter(Boolean).join(' · ');
      }

      /* --- The editor --- */
      function open(file) {
        if (file !== current) {
          current = file;
          title.textContent = file.name + '.txt';
          area.value = file.text;
          area.readOnly = !file.version;
          area.setSelectionRange(0, 0);
          area.scrollTop = area.scrollLeft = 0;
          blank.hidden = true;
          editor.hidden = false;
          show();
          if (!changed(file)) readCurrent();
        }
        /* On a narrow screen the editor is below the tree. */
        editor.scrollIntoView({ block: 'nearest' });
      }

      /* Gets the open file as it is on the disk now. */
      async function readCurrent() {
        var file = current;
        try {
          var got = await Files.read(file.path);
          /* Typed in, or saved, while it was on its way. */
          if (changed(file)) return;
          var same = file.version && got.text === file.text;
          file.saved = file.text = got.text;
          file.version = got.version;
          if (file !== current) return;
          area.readOnly = false;
          if (!same) {
            area.value = file.text;
            area.setSelectionRange(0, 0);
          }
          show();
        } catch (error) {
          fail(error);
        }
      }

      async function saveFile(file, version) {
        if (file.saving || !changed(file)) return;
        file.saving = true;
        var text = file.text;
        try {
          file.version = (await Files.save(file.path, text, version)).version;
          file.saved = text;
        } catch (error) {
          if (error.conflict) {
            UI.toast(error.message, {
              variant: 'danger',
              duration: 15000,
              action: 'Save anyway',
              onAction: function () { saveFile(file, null); }
            });
          } else {
            fail(error);
          }
        }
        file.saving = false;
        show();
      }

      function saveCurrent() { if (current) saveFile(current, current.version); }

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

  /* --- Tag completion in the prompt boxes ------------------------------------ */
  /* Typing suggests tags, "__" suggests wildcards, and "<" suggests LoRAs.
     data-tag-complete goes on the prompt box. With the value "no-loras" it
     leaves LoRAs out, since the backend reads them from the positive prompt
     only. */
  (function () {
    var LIMIT = 50;
    var enabled = document.getElementById('use-tag-complete');
    remember(enabled, 'generator-tag-complete');
    /* Most used first. They arrive a moment after the page. */
    var tags = [];
    /* Faces such as ^_^, which are not two words. */
    var keep = [];

    /* What a name is searched by: "ink_wash/xl" gives "ink wash xl". */
    function plain(text) { return text.toLowerCase().replace(/[\s_.\/-]+/g, ' ').trim(); }

    Files.tags().then(function (got) {
      keep = got.keep;
      tags = got.tags.map(function (tag) {
        /* Commas at both ends let one search find a whole alias, or the start
           of one. */
        var aliases = tag[2] ? ',' + plain(tag[2]).replace(/ ?, ?/g, ',') + ',' : '';
        return { name: tag[0], key: plain(tag[0]), count: tag[1], aliases: aliases, list: tag[2] };
      });
    }).catch(fail);

    /* 5256195 gives "5.3M". The file of extra tags has a remark instead. */
    var compact = new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 });

    /* A tag as it is suggested: with spaces for underscores, how often it is
       used, and the alias it was found by, if that is how. */
    function tagChoice(tag, phrase) {
      var count = typeof tag.count === 'number' ? compact.format(tag.count) : tag.count;
      var alias = tag.key.indexOf(phrase) > -1 ? '' : tag.list.split(',').filter(function (alias) {
        return plain(alias).indexOf(phrase) === 0;
      })[0];
      return {
        name: keep.indexOf(tag.name) > -1 ? tag.name : tag.name.replace(/_/g, ' '),
        note: (alias ? alias.replace(/_/g, ' ') + ' · ' : '') + count
      };
    }

    function wildcards() {
      return wildcardNames.map(function (name) { return { name: name }; });
    }

    /* Read from the page each time, so that it follows the list there. */
    function loras() {
      var found = [];
      each('#panel-loras .library-card', function (card) {
        found.push({ name: card.querySelector('.library-title').textContent, note: card.dataset.base });
      });
      return found;
    }

    /* What is being typed at the caret: the text to look for, the choices, the
       stretch of the prompt that a choice replaces, and what it puts there.
       Null when there is nothing to suggest. */
    function read(field) {
      var caret = field.selectionStart;
      if (caret !== field.selectionEnd) return null;
      /* A finished wildcard is blanked out, so that its closing "__" does not
         look like the start of another. */
      var before = field.value.slice(0, caret).replace(/__[^\n,(){}$#]+?__/g, function (match) {
        return Array(match.length + 1).join(',');
      });
      var after = field.value.slice(caret);
      var typed;
      var rest;

      if ((typed = /__([^\s,]*)$/.exec(before))) {
        rest = /^[^\s,]*?__/.exec(after) || /^[^\s,]*/.exec(after);
        return {
          query: typed[1],
          choices: wildcards(),
          start: typed.index,
          end: caret + rest[0].length,
          write: function (name) { return '__' + name + '__'; }
        };
      }

      if ((typed = /<([^<>,\n]*)$/.exec(before))) {
        if (field.getAttribute('data-tag-complete') === 'no-loras') return null;
        var query = typed[1].toLowerCase();
        query = 'lora:'.indexOf(query) === 0 ? '' : query.replace(/^lora:/, '');
        /* After the name comes the weight, which is not looked up. */
        if (query.indexOf(':') > -1) return null;
        /* Changing the name in a finished tag keeps its weight. */
        rest = /^[^<>:,\n]*(:[^<>,\n]*)?>/.exec(after) || [''];
        return {
          query: query,
          choices: loras(),
          start: typed.index,
          end: caret + rest[0].length,
          write: function (name) { return '<lora:' + name + (rest[1] || ':1') + '>'; }
        };
      }

      /* Brackets, ":" and "|" mark emphasis and prompt editing. */
      typed = /(:?)\s*([^,\n()[\]{}<>|:]*)$/.exec(before);
      /* A number after ":" is a weight. */
      if (!words(typed[2]).length || (typed[1] && /^[\d.\s]+$/.test(typed[2]))) return null;
      rest = /^[^\s,()[\]{}<>|:]*/.exec(after)[0];
      var next = after.slice(rest.length);
      return {
        query: typed[2].replace(/_/g, ' '),
        choices: tags,
        start: caret - typed[2].length,
        end: caret + rest.length,
        /* Brackets in a name are escaped, or they would be read as emphasis.
           A comma sets the tag off from what follows, unless something
           already does. */
        write: function (name) {
          return name.replace(/[()[\]]/g, '\\$&') + (/^\s*[,)\]}>|:]/.test(next) ? '' : /^[^\S\n]/.test(next) ? ',' : ', ');
        }
      };
    }

    /* Names that start with the query, or have it as an alias, then names with a
       word that does, then those with an alias that does, then names that hold
       every word of it. Each group keeps the list's order. */
    function search(choices, query) {
      var phrase = plain(query);
      var wanted = phrase.split(' ');
      var ranks = [[], [], [], []];
      for (var i = 0; i < choices.length && ranks[0].length < LIMIT; i++) {
        var choice = choices[i];
        var name = choice.key === undefined ? plain(choice.name) : choice.key;
        var aliases = phrase && choice.aliases;
        if (name.indexOf(phrase) === 0) ranks[0].push(choice);
        else if (aliases && aliases.indexOf(',' + phrase + ',') > -1) ranks[0].push(choice);
        else if (name.indexOf(' ' + phrase) > -1) ranks[1].push(choice);
        else if (aliases && aliases.indexOf(',' + phrase) > -1) ranks[2].push(choice);
        else if (wanted.every(function (word) { return name.indexOf(word) > -1; })) ranks[3].push(choice);
      }
      var found = ranks[0].concat(ranks[1], ranks[2], ranks[3]).slice(0, LIMIT);
      return choices === tags ? found.map(function (tag) { return tagChoice(tag, phrase); }) : found;
    }

    each('[data-tag-complete]', function (field) {
      var box = document.createElement('div');
      var popup = document.createElement('div');
      var list = document.createElement('ul');
      var active = null;
      var place = null;
      var caret = 0;
      var writing = false;

      box.className = 'combobox';
      popup.className = 'combobox-popup';
      list.className = 'listbox';
      list.id = field.id + '-tags';
      list.setAttribute('role', 'listbox');
      list.setAttribute('aria-label', 'Suggestions');
      field.parentNode.insertBefore(box, field);
      popup.appendChild(list);
      box.appendChild(field);
      box.appendChild(popup);
      field.setAttribute('autocomplete', 'off');
      field.setAttribute('aria-autocomplete', 'list');
      field.setAttribute('aria-controls', list.id);

      function isOpen() { return box.dataset.open === 'true'; }

      function activate(option) {
        if (active) {
          active.classList.remove('is-active');
          active.setAttribute('aria-selected', 'false');
        }
        active = option;
        if (!active) {
          field.removeAttribute('aria-activedescendant');
          return;
        }
        active.classList.add('is-active');
        active.setAttribute('aria-selected', 'true');
        active.scrollIntoView({ block: 'nearest' });
        field.setAttribute('aria-activedescendant', active.id);
      }

      function close() {
        activate(null);
        box.dataset.open = 'false';
      }

      function row(choice, index) {
        var option = document.createElement('li');
        option.className = 'listbox-option';
        option.id = list.id + '-' + index;
        option.setAttribute('role', 'option');
        option.setAttribute('aria-selected', 'false');
        option.dataset.name = choice.name;

        var title = document.createElement('span');
        title.className = 'listbox-option-title grow';
        var at = choice.name.toLowerCase().indexOf(place.query.toLowerCase());
        if (at > -1 && place.query) {
          var mark = document.createElement('mark');
          mark.textContent = choice.name.substr(at, place.query.length);
          title.append(choice.name.slice(0, at), mark, choice.name.slice(at + place.query.length));
        } else {
          title.textContent = choice.name;
        }
        option.appendChild(title);

        if (choice.note) {
          var note = document.createElement('span');
          note.className = 'listbox-option-subtitle';
          note.textContent = choice.note;
          option.appendChild(note);
        }
        return option;
      }

      function suggest() {
        place = read(field);
        var found = place ? search(place.choices, place.query) : [];
        if (!found.length) {
          close();
          return;
        }
        activate(null);
        caret = field.selectionStart;
        list.textContent = '';
        found.forEach(function (choice, index) { list.appendChild(row(choice, index)); });
        list.scrollTop = 0;
        if (isOpen()) return;
        box.dataset.open = 'true';
        /* The box goes last, so it wins where there is no room for both. */
        popup.scrollIntoView({ block: 'nearest' });
        field.scrollIntoView({ block: 'nearest' });
      }

      function accept(option) {
        var text = place.write(option.dataset.name);
        writing = true;
        field.setSelectionRange(place.start, place.end);
        /* Typed in rather than set, so that Ctrl+Z takes it back. */
        if (!document.execCommand('insertText', false, text)) {
          field.setRangeText(text, place.start, place.end, 'end');
          field.dispatchEvent(new Event('input', { bubbles: true }));
        }
        writing = false;
        close();
      }

      field.addEventListener('input', function (event) {
        /* The LoRA and Wildcards tabs write to the prompt as well. */
        if (!enabled.checked || writing || event.isComposing || document.activeElement !== field) return;
        suggest();
      });

      field.addEventListener('keydown', function (event) {
        if (!isOpen() || event.isComposing || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
        if (event.key === 'ArrowDown') {
          activate((active && active.nextElementSibling) || list.firstElementChild);
        } else if (event.key === 'ArrowUp') {
          activate((active && active.previousElementSibling) || list.lastElementChild);
        } else if (event.key === 'Tab') {
          accept(active || list.firstElementChild);
        } else if (event.key === 'Enter' && active) {
          /* With nothing highlighted, Enter still starts a new line. */
          accept(active);
        } else if (event.key === 'Escape') {
          close();
        } else {
          return;
        }
        event.preventDefault();
      });

      /* The suggestions are for where the caret was. */
      document.addEventListener('selectionchange', function () {
        if (isOpen() && (field.selectionStart !== caret || field.selectionEnd !== caret)) close();
      });
      field.addEventListener('blur', close);
      /* Keeps the focus, and a phone's keyboard, in the prompt. */
      popup.addEventListener('mousedown', function (event) { event.preventDefault(); });
      list.addEventListener('click', function (event) {
        var option = event.target.closest('.listbox-option');
        if (option) accept(option);
      });
    });
  })();

  /* --- PNG Info: sending to txt2img or img2img -------------------------------- */
  /* This goes before the image inputs, to hear the first "imageschange". */
  (function () {
    var panel = document.getElementById('panel-info');
    var output = document.getElementById('info-output');
    var latest = null;
    /* While Forge reads the metadata of the latest image. */
    var reading = false;

    /* Reads the text the backend stores in an image: the prompt, then
       "Negative prompt:", then one line of settings. Either prompt can take
       several lines, and a value with a comma in it is in quotes. */
    function parse(text) {
      var lines = text.trim().split('\n');
      var settings = {};
      var found = 0;
      lines[lines.length - 1].replace(/\s*(\w[\w \-/]+):\s*("(?:\\.|[^\\"])+"|[^,]*)(?:,|$)/g, function (match, name, value) {
        settings[name] = value.trim();
        found++;
      });
      /* With so few, it is a prompt that has a colon in it. */
      if (found < 3) settings = {};
      else lines.pop();

      var prompts = lines.join('\n').split(/^Negative prompt:/m);
      return { prompt: prompts[0].trim(), negative: prompts.slice(1).join('').trim(), settings: settings };
    }

    /* Returns the settings that could not be copied. */
    function sendSettings(tab) {
      var info = parse(output.value);
      var settings = info.settings;
      var skipped = [];

      function field(name) { return document.getElementById(tab + '-' + name); }

      function fits(input, value) {
        return value !== '' && Number(value) >= Number(input.min) && Number(value) <= Number(input.max);
      }

      /* A setting the image does not have keeps its value in the tab. So does
         one the tab cannot hold, and the message at the end names it. */
      function copy(name, write) {
        if (settings[name] !== undefined && !write(settings[name])) skipped.push(name + ' ' + settings[name]);
      }

      function number(id) {
        return function (value) {
          if (!fits(field(id), value)) return false;
          setNumber(field(id), Number(value));
          return true;
        };
      }

      function choice(id) {
        return function (value) {
          var option = Array.prototype.filter.call(field(id).querySelectorAll('.listbox-option'), function (option) {
            return option.dataset.value.toLowerCase() === value.toLowerCase();
          })[0];
          if (option) option.click();
          return !!option;
        };
      }

      function prompt(id, text) {
        field(id).value = text;
        field(id).dispatchEvent(new Event('input', { bubbles: true }));
      }

      /* Older images have the two in one, such as "DPM++ 2M Karras". */
      if (settings.Sampler && !settings['Schedule type']) {
        each('.listbox-option', function (option) {
          var end = ' ' + option.dataset.value;
          if (!settings.Sampler.endsWith(end)) return;
          settings.Sampler = settings.Sampler.slice(0, -end.length);
          settings['Schedule type'] = option.dataset.value;
        }, field('scheduler'));
      }

      prompt('prompt', info.prompt);
      prompt('negative', info.negative);
      copy('Sampler', choice('sampler'));
      copy('Schedule type', choice('scheduler'));
      copy('Steps', number('steps'));
      copy('CFG scale', number('cfg'));
      copy('Batch size', number('batch-size'));
      copy('Size', function (value) {
        var size = value.split('x');
        if (size.length !== 2 || !fits(field('width'), size[0]) || !fits(field('height'), size[1])) return false;
        field('width').closest('[data-size]').dispatchEvent(new CustomEvent('sizeset', {
          detail: { width: Number(size[0]), height: Number(size[1]) }
        }));
        return true;
      });
      copy('Seed', function (value) {
        if (!/^-?\d+$/.test(value)) return false;
        field('seed').value = value;
        return true;
      });
      if (field('denoise')) copy('Denoising strength', number('denoise'));
      if (field('hires') && Object.keys(settings).length) sendHires();
      return skipped;

      /* Unlike the rest, this is switched off for an image that was made without
         it, since that image could not be made again with it on. */
      function sendHires() {
        var used = ['Hires upscale', 'Hires upscaler', 'Hires resize'].some(function (name) {
          return settings[name] !== undefined;
        });
        if (used && field('hires').closest('.hires').hidden) {
          skipped.push('Hires. fix');
          return;
        }
        if (field('hires').checked !== used) field('hires').click();
        if (!used) return;
        /* Left out of an image where they are those of the first pass. */
        settings['Hires steps'] = settings['Hires steps'] || '0';
        settings['Hires CFG Scale'] = settings['Hires CFG Scale'] || settings['CFG scale'];
        copy('Hires upscaler', choice('hires-upscaler'));
        copy('Hires steps', number('hires-steps'));
        copy('Denoising strength', number('hires-denoise'));
        copy('Hires upscale', number('hires-scale'));
        copy('Hires CFG Scale', number('hires-cfg'));
        /* A size in pixels, for which there is no field. */
        copy('Hires resize', function () { return false; });
      }
    }

    function send(tab) {
      /* An image with no metadata leaves the tab's settings alone. */
      var skipped = output.value.trim() ? sendSettings(tab) : [];
      var input = document.querySelector('#panel-' + tab + ' [data-image-input]');
      if (input) input.dispatchEvent(new CustomEvent('imageset', { detail: latest.file }));

      /* The button goes out of sight with its tab, so the focus moves on. */
      var button = document.getElementById('tab-' + tab);
      button.click();
      button.focus();
      if (skipped.length) UI.toast('Not copied: ' + skipped.join(', '));
    }

    /* img2img can use an image that has no metadata. */
    function update() {
      each('[data-info-send]', function (button) {
        var image = button.getAttribute('data-info-send') === 'img' && latest && !reading;
        button.disabled = !image && !output.value.trim();
      }, panel);
    }

    each('[data-info-send]', function (button) {
      button.addEventListener('click', function () { send(button.getAttribute('data-info-send')); });
    }, panel);
    panel.querySelector('[data-image-input]').addEventListener('imageschange', async function (event) {
      var image = latest = event.detail.images[0];
      reading = !!image;
      update();
      if (!image) return;
      var info = '';
      try {
        info = await Forge.pngInfo(image.file);
        if (!info && image === latest) UI.toast('This image has no metadata');
      } catch (error) {
        fail(error);
      }
      /* Another image may have been chosen meanwhile. */
      if (image !== latest) return;
      output.value = info;
      reading = false;
      update();
    });
  })();

  /* --- Generating ------------------------------------------------------------ */
  /* This goes before the image inputs too, for the same reason. */
  each('[data-generate]', function (button) {
    var panel = button.closest('.tab-panel');
    var stopButton = panel.querySelector('[data-stop]');
    /* "txt" or "img", which starts the id of each field in the tab. */
    var tab = panel.id.replace('panel-', '');
    var gallery = panel.querySelector('.generator-gallery');
    var blank = panel.querySelector('.generator-empty');
    var progress = panel.querySelector('[data-progress]');
    var seedGroup = panel.querySelector('[data-seed]');
    var input = panel.querySelector('[data-image-input]');
    var source = null;
    var images = [];
    var preview = null;
    var viewer = null;
    var stale = false;
    /* Ends the run, if there is one. */
    var stop = null;
    /* The task that is being followed. */
    var watched = null;

    if (input) input.addEventListener('imageschange', function (event) { source = event.detail.images[0]; });

    function field(name) { return document.getElementById(tab + '-' + name); }

    /* --- The results --- */
    function tile(src, alt) {
      var item = document.createElement('div');
      item.className = 'gallery-item';
      var image = document.createElement('img');
      image.src = src;
      image.alt = alt;
      item.appendChild(image);
      return item;
    }

    function show() {
      /* An open viewer stays as it is until it is closed. */
      stale = !!viewer && viewer.dataset.open === 'true';
      if (stale) return;

      var focused = Array.prototype.indexOf.call(gallery.children, document.activeElement);
      var files = {};
      gallery.textContent = '';
      if (preview) gallery.appendChild(preview);
      images.forEach(function (image, index) {
        var item = tile(image.url, 'Result ' + (index + 1) + ', seed ' + image.seed);
        item.setAttribute('data-lightbox-item', '');
        item.setAttribute('data-caption', 'Seed ' + image.seed);
        gallery.appendChild(item);
        files[image.url] = image.seed + '.' + image.type;
      });
      gallery.hidden = !gallery.children.length;
      blank.hidden = !gallery.hidden;

      /* The kit takes the images in once, and takes the first viewer on the
         page for them. So each new set gets a viewer, put before the others. */
      if (viewer) viewer.remove();
      viewer = null;
      if (images.length) {
        viewer = makeViewer(files);
        var other = document.querySelector('.lightbox');
        if (other) other.before(viewer);
        else document.body.appendChild(viewer);
        new MutationObserver(function () { if (stale) show(); })
          .observe(viewer, { attributes: true, attributeFilter: ['data-open'] });
        delete gallery.dataset.boundLightbox;
        UI.init(gallery.parentNode);
      }
      if (focused > -1 && gallery.children[focused]) gallery.children[focused].focus();
    }

    function showPreview(src) {
      if (preview) {
        preview.firstChild.src = src;
        return;
      }
      preview = tile(src, 'Preview');
      preview.classList.add('generator-preview');
      show();
    }

    /* --- Progress --- */
    function say(share, text) {
      var percent = Math.round(share * 100);
      progress.querySelector('.progress-bar').style.width = percent + '%';
      progress.querySelector('[role="progressbar"]').setAttribute('aria-valuenow', percent);
      progress.querySelector('p').textContent = text;
    }

    /* Follows a task until "watched" says otherwise. */
    async function watch(task, batch, count, begin) {
      var seen = -1;
      var label = count > 1 ? 'Batch ' + (batch + 1) + ' of ' + count + ' · ' : '';
      say(batch / count, label + 'starting');
      while (watched === task) {
        await new Promise(function (resolve) { setTimeout(resolve, 500); });
        if (watched !== task) return;
        var now;
        /* The request for the images reports what goes wrong. */
        try { now = await Forge.progress(task, seen); } catch (error) { continue; }
        if (watched !== task) return;
        if (!now.active) {
          if (now.queued) say(batch / count, label + 'waiting for Forge to finish something else');
          continue;
        }
        var share = (batch + now.progress) / count;
        say(share, label + (now.progress ? Math.round(share * 100) + '%' : 'loading'));
        if (now.live_preview) {
          seen = now.id_live_preview;
          begin();
          showPreview(now.live_preview);
        }
      }
    }

    /* --- A run --- */
    /* What the fields say, or null if one of them cannot be used. */
    async function settings() {
      var numbers = {
        steps: 'steps', width: 'width', height: 'height', batch_size: 'batch-size', cfg_scale: 'cfg'
      };
      if (input) numbers.denoising_strength = 'denoise';
      var hires = !!field('hires') && field('hires').checked && !field('hires').closest('.hires').hidden;
      if (hires) {
        Object.assign(numbers, {
          hr_second_pass_steps: 'hires-steps', denoising_strength: 'hires-denoise', hr_scale: 'hires-scale', hr_cfg: 'hires-cfg'
        });
      }
      var result = {
        prompt: field('prompt').value,
        negative_prompt: field('negative').value,
        sampler_name: chosen(tab + '-sampler')[0],
        scheduler: chosen(tab + '-scheduler')[0]
      };
      if (hires) {
        result.enable_hr = true;
        result.hr_upscaler = chosen(tab + '-hires-upscaler')[0];
        /* Forge fails without this. It keeps the VAE and text encoders. */
        result.hr_additional_modules = ['Use same choices'];
      }

      var wrong = Object.values(numbers).concat('batch-count').map(field).filter(function (box) {
        return box.value === '' || !box.checkValidity();
      })[0];
      if (wrong) {
        var fold = wrong.closest('details');
        if (fold) fold.open = true;
        wrong.focus();
        if (wrong.reportValidity()) UI.toast('This field needs a number');
        return null;
      }
      Object.keys(numbers).forEach(function (name) { result[name] = Number(field(numbers[name]).value); });

      var seed = field('seed').value.trim() || '-1';
      if (!/^(-1|\d+)$/.test(seed)) {
        field('seed').focus();
        UI.toast('The seed has to be a whole number, or -1');
        return null;
      }
      result.seed = Number(seed);

      if (!chosen('checkpoint').length) {
        UI.toast('Pick a checkpoint in the Settings tab first');
        return null;
      }
      if (input) {
        if (!source) {
          UI.toast('Choose an input image first');
          return null;
        }
        result.init_images = [await Forge.dataURL(source.file)];
      }
      return result;
    }

    /* Each batch is a request of its own, so its images show as soon as they
       are done, and no request lasts long enough for a browser to give up on
       it. The seeds count up from the first, as they do in Forge.

       Stopping does not wait for Forge, which can take a while if it is loading
       a model. The unfinished image is dropped. */
    async function run() {
      var job = null;
      var stopping = false;
      var stopped = new Promise(function (resolve) {
        stop = function () {
          stopping = true;
          if (job) job.stop();
          resolve(null);
        };
      });

      var body = await settings();
      if (!body) return;
      var count = Number(field('batch-count').value);
      var models = { checkpoint: chosen('checkpoint')[0], modules: chosen('modules') };
      var begun = false;

      /* The last results stay until there is something to replace them. */
      function begin() {
        if (begun) return;
        begun = true;
        images.forEach(function (image) { URL.revokeObjectURL(image.url); });
        images = [];
        gallery.style.setProperty('--ratio', body.width + ' / ' + body.height);
      }

      for (var batch = 0; batch < count && !stopping; batch++) {
        job = Forge.generate(tab + '2img', body, models);
        watched = job.task;
        watch(job.task, batch, count, begin);
        var made = await Promise.race([job.images, stopped]);
        if (stopping) return;
        watched = null;
        preview = null;
        begin();
        made.forEach(function (image) {
          images.push({ url: URL.createObjectURL(image.blob), type: image.blob.type.split('/')[1], seed: image.seed });
        });
        show();
        if (!made.length) break;
        var last = made[made.length - 1].seed;
        seedGroup.setAttribute('data-last-seed', last);
        seedGroup.querySelector('[data-seed-reuse]').disabled = false;
        body.seed = last + 1;
      }
    }

    button.addEventListener('click', async function () {
      button.disabled = true;
      stopButton.disabled = false;
      say(0, 'Starting');
      progress.hidden = false;
      try {
        await run();
      } catch (error) {
        fail(error);
      }
      watched = null;
      stop = null;
      if (preview) {
        preview = null;
        show();
      }
      progress.hidden = true;
      button.disabled = false;
      stopButton.disabled = true;
    });
    stopButton.addEventListener('click', function () { if (stop) stop(); });
  });

  /* Ctrl+Enter generates in the tab that is open. It is heard before the fields
     get it, since a dropdown has its own use for Enter. */
  document.addEventListener('keydown', function (event) {
    if (!(event.ctrlKey || event.metaKey) || event.shiftKey || event.altKey || event.key !== 'Enter') return;
    var button = document.querySelector('.tab-panel:not([hidden]) [data-generate]');
    /* The page is inert while a dialog or the viewer is over it. */
    if (!button || button.closest('[inert]')) return;
    event.preventDefault();
    event.stopPropagation();
    if (button.disabled || event.repeat || event.isComposing) return;
    /* Leaving a field is what makes it take in what was typed, as a click on the
       button would. A dropdown only closes if the focus stays away. */
    var field = document.activeElement;
    button.focus({ preventScroll: true });
    if (!field.closest('[data-combobox]')) field.focus({ preventScroll: true });
    button.click();
  }, true);

  /* --- Tagger ------------------------------------------------------------------ */
  (function () {
    var panel = document.getElementById('panel-tagger');
    var output = document.getElementById('tagger-output');
    var button = panel.querySelector('[data-interrogate]');
    var images = [];

    panel.querySelector('[data-image-input]').addEventListener('imageschange', function (event) {
      images = event.detail.images;
    });

    button.addEventListener('click', async function () {
      var model = chosen('tagger-model')[0];
      var batch = images;
      if (!batch.length) return UI.toast('Choose an image first');
      if (!model) return UI.toast('Pick an interrogator first');
      var results = [];
      button.disabled = true;
      output.value = '';
      try {
        for (var index = 0; index < batch.length; index++) {
          button.textContent = batch.length > 1 ? 'Interrogating ' + (index + 1) + ' of ' + batch.length + '…' : 'Interrogating…';
          var tags = await Forge.interrogate(batch[index].file, model);
          /* The tags are for images that are no longer there. */
          if (batch !== images) break;
          results.push(batch.length > 1 ? batch[index].name + '\n' + tags : tags);
          output.value = results.join('\n\n');
        }
      } catch (error) {
        fail(error);
      }
      button.disabled = false;
      button.textContent = 'Interrogate image';
    });

    var unload = panel.querySelector('[data-unload]');
    unload.addEventListener('click', function () {
      busy(unload, async function () { UI.toast(await Forge.unloadInterrogators()); });
    });
  })();

  /* --- Lists from Forge ---------------------------------------------------------- */
  (function () {
    var banner = document.querySelector('[data-offline]');
    var retry = banner.querySelector('button');

    function byName(a, b) { return a.name.localeCompare(b.name); }

    /* Keeps what is picked. At first that is nothing, and "usual" gets picked. */
    function fillKeeping(id, options, usual) {
      var picked = chosen(id);
      fillDropdown(id, options, picked.length ? picked : [usual]);
    }

    /* The same list in txt2img and img2img, each with its own choice. */
    function fillBoth(name, options, usual) {
      ['txt-', 'img-'].forEach(function (tab) { fillKeeping(tab + name, options, usual); });
    }

    async function loadCheckpoints(picked) {
      var items = (await Forge.checkpoints()).sort(byName);
      fillDropdown('checkpoint', items.map(function (item) {
        return { value: item.name, label: (item.folder ? item.folder + '/' : '') + item.title };
      }), picked);
      fillLibrary.checkpoints(items);
    }

    async function loadModules(picked) { fillDropdown('modules', await Forge.modules(), picked); }

    async function loadLoras() { fillLibrary.loras((await Forge.loras()).sort(byName)); }

    async function loadWildcards() {
      var got = await Files.wildcards();
      wildcardNames = got.files.concat(got.structured);
      fillLibrary.wildcards(got.files);
    }
    loadWildcards().catch(fail);

    async function loadInterrogators() {
      fillKeeping('tagger-model', await Forge.interrogators(), 'WD14 EVA02 v3 Large');
    }

    /* Starts with the checkpoint that is picked in Forge. */
    async function start() {
      var current = await Forge.current();
      await Promise.all([
        Forge.samplers().then(function (list) { fillBoth('sampler', list, 'DPM++ 2M'); }),
        Forge.schedulers().then(function (list) { fillBoth('scheduler', list, 'Karras'); }),
        Forge.upscalers().then(function (list) { fillKeeping('txt-hires-upscaler', list, 'Latent'); }),
        loadCheckpoints([current.checkpoint]),
        loadModules(current.modules),
        loadLoras()
      ]);
    }

    async function connect() {
      retry.disabled = true;
      try {
        await start();
        banner.hidden = true;
      } catch (error) {
        banner.querySelector('.banner-text').textContent = error.message +
          (error.offline ? '. Start it with webui-user.bat, then retry.' : '');
        banner.hidden = false;
      }
      retry.disabled = false;
    }
    retry.addEventListener('click', connect);
    connect();

    /* This list comes in a file of 3 MB, so it waits until the tab is opened. */
    var tagger = document.getElementById('panel-tagger');
    var asked = false;
    new MutationObserver(function () {
      if (tagger.hidden || asked) return;
      asked = true;
      loadInterrogators().catch(function (error) {
        asked = false;
        fail(error);
      });
    }).observe(tagger, { attributes: true, attributeFilter: ['hidden'] });

    var REFRESH = {
      checkpoints: async function () {
        await Forge.refreshCheckpoints();
        await loadCheckpoints(chosen('checkpoint'));
      },
      loras: async function () {
        await Forge.refreshLoras();
        await loadLoras();
      },
      models: async function () {
        await Forge.refreshModules();
        await Promise.all([REFRESH.checkpoints(), loadModules(chosen('modules'))]);
      },
      interrogators: loadInterrogators,
      wildcards: loadWildcards
    };
    refreshLibrary.checkpoints = REFRESH.checkpoints;
    refreshLibrary.loras = REFRESH.loras;
    each('[data-refresh]', function (button) {
      button.addEventListener('click', function () { busy(button, REFRESH[button.getAttribute('data-refresh')]); });
    });

    var unload = document.querySelector('[data-unload-models]');
    unload.addEventListener('click', function () {
      busy(unload, async function () {
        await Forge.unloadModels();
        UI.toast('Models unloaded from VRAM');
      });
    });
  })();

  /* --- Civitai ----------------------------------------------------------------- */
  (function () {
    var panel = document.getElementById('panel-civitai');
    var form = panel.querySelector('form');
    var search = panel.querySelector('[data-civitai-search]');
    var kinds = panel.querySelectorAll('[data-civitai-kind] .button');
    var base = panel.querySelector('[data-civitai-base]');
    var sort = panel.querySelector('[data-civitai-sort]');
    var nsfw = panel.querySelector('[data-civitai-nsfw]');
    var status = panel.querySelector('.library-status');
    var grid = panel.querySelector('.library-grid');
    var empty = panel.querySelector('.library-empty');
    var list = panel.querySelector('.civitai-downloads');
    var dialog = document.getElementById('civitai-model');
    var versions = document.getElementById('civitai-version');
    var files = document.getElementById('civitai-file');
    var download = dialog.querySelector('[data-civitai-download]');
    /* What went wrong. A toast would be dimmed behind the open dialog. */
    var problem = dialog.querySelector('.civitai-problem');

    var NOUNS = { loras: 'LoRA', checkpoints: 'checkpoint' };
    var compact = new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 });

    function size(bytes) {
      return bytes < 1e9 ? Math.round(bytes / 1e6) + ' MB' : (bytes / 1e9).toFixed(2) + ' GB';
    }

    function element(tag, className, text) {
      var made = document.createElement(tag);
      made.className = className;
      if (text) made.textContent = text;
      return made;
    }

    function picture(url) {
      var image = document.createElement('img');
      image.alt = '';
      image.loading = 'lazy';
      image.referrerPolicy = 'no-referrer';
      image.src = url;
      return image;
    }

    /* Descriptions are HTML that anyone can write, so only the text is used. */
    function plainText(html) {
      var page = new DOMParser().parseFromString(html.replace(/<br[^>]*>|<\/(p|li|h\d|pre|blockquote)>/gi, '$&\n'), 'text/html');
      return page.body.textContent.replace(/[^\S\n]+/g, ' ').replace(/ ?\n\s*/g, '\n').trim();
    }

    /* --- Searching --- */
    /* What the results are for. "More" goes on with the same, whatever the
       fields say by then. */
    var wanted = null;
    var found = [];
    /* The newest request. Answers to older ones are dropped. */
    var latest = 0;

    function kind() {
      return Array.prototype.filter.call(kinds, function (button) {
        return button.getAttribute('aria-pressed') === 'true';
      })[0].value;
    }

    function remember() {
      try {
        localStorage.setItem('generator-civitai', JSON.stringify({
          kind: kind(), base: base.value, sort: sort.value, nsfw: nsfw.checked
        }));
      } catch (e) {}
    }

    function isHere(model) {
      return model.versions.some(function (version) {
        return version.files.some(function (file) { return file.here; });
      });
    }

    /* The version a model opens with: the one asked for, or else the newest for
       the base model that was picked. */
    function firstVersion(model) {
      function pick(test) { return model.versions.filter(test)[0]; }
      return pick(function (version) { return version.id === wanted.version; }) ||
        pick(function (version) { return version.base === wanted.base; }) || model.versions[0];
    }

    function makeCard(model) {
      var version = firstVersion(model);
      var card = element('button', 'card card-interactive library-card civitai-card');
      card.type = 'button';
      card.title = model.name;
      var frame = element('span', 'library-preview');
      frame.append(UI.icon('image', 'icon-lg'));
      if (version.images[0]) frame.append(picture(version.images[0]));
      var mark = UI.icon('check', 'icon-sm library-check');
      mark.removeAttribute('aria-hidden');
      mark.setAttribute('role', 'img');
      mark.setAttribute('aria-label', 'In your library');
      frame.append(mark);
      var title = element('span', 'library-title', model.name);
      title.append(element('span', 'civitai-note', version.base + ' · ' + compact.format(model.downloads) + ' downloads'));
      card.append(frame, title);
      card.addEventListener('click', function () { open(model); });
      model.card = card;
      showHere(model);
      return card;
    }

    function showHere(model) { model.card.classList.toggle('is-here', isHere(model)); }

    function makeMore(cursor) {
      var more = element('button', 'button button-outlined civitai-more', 'Show more');
      more.type = 'button';
      more.addEventListener('click', function () {
        busy(more, async function () {
          var request = latest;
          var got = await Civitai.search(Object.assign({}, wanted.fields, { cursor: cursor }));
          if (request !== latest) return;
          var focused = document.activeElement === more;
          more.remove();
          var first = add(got);
          if (focused && first) first.focus();
        });
      });
      return more;
    }

    /* Returns the first new card. */
    function add(got) {
      /* A model can come twice, if the order changed between two pages. */
      var fresh = got.models.filter(function (model) {
        return !found.some(function (other) { return other.id === model.id; });
      });
      found = found.concat(fresh);
      var cards = fresh.map(makeCard);
      grid.append.apply(grid, cards);
      if (got.cursor) grid.append(makeMore(got.cursor));
      grid.hidden = !grid.children.length;
      empty.hidden = !grid.hidden;
      status.textContent = found.length + (got.cursor ? '+ ' : ' ') +
        (wanted.version ? 'model' : NOUNS[wanted.fields.kind]) + (found.length === 1 ? '' : 's');
      return cards[0];
    }

    async function run() {
      var request = ++latest;
      var fields = { text: search.value, kind: kind(), base: base.value, sort: sort.value, nsfw: nsfw.checked };
      remember();
      status.textContent = 'Searching…';
      try {
        var got = await Civitai.search(fields);
        if (request !== latest) return;
        wanted = { fields: fields, base: fields.base, version: got.version };
        found = [];
        grid.textContent = '';
        grid.scrollTop = 0;
        add(got);
      } catch (error) {
        if (request !== latest) return;
        status.textContent = 'The search failed';
        fail(error);
      }
    }

    form.addEventListener('submit', function (event) {
      event.preventDefault();
      run();
    });
    /* The kit's own handler has marked the button by then. */
    each('.button', function (button) {
      button.addEventListener('click', function () { setTimeout(run); });
    }, panel.querySelector('[data-civitai-kind]'));
    [base, sort, nsfw].forEach(function (field) { field.addEventListener('change', run); });

    /* --- One model --- */
    var opened = null;

    function current() {
      return opened.versions.filter(function (version) { return String(version.id) === versions.value; })[0];
    }

    function currentFile() {
      return current().files.filter(function (file) { return String(file.id) === files.value; })[0];
    }

    function choice(value, label) {
      var option = document.createElement('option');
      option.value = value;
      option.textContent = label;
      return option;
    }

    /* A part of the dialog that is left out when there is nothing in it. */
    function section(name, text) {
      var part = dialog.querySelector('[data-civitai-' + name + ']');
      (part.querySelector('.civitai-text') || part).textContent = text;
      part.hidden = !text;
    }

    function showFile() {
      var file = currentFile();
      problem.textContent = '';
      download.querySelector('span').textContent = 'Download · ' + size(file.size);
    }

    function showVersion() {
      var version = current();
      var images = dialog.querySelector('.civitai-images');
      images.replaceChildren.apply(images, version.images.map(picture));
      images.scrollLeft = 0;
      images.hidden = !version.images.length;
      files.replaceChildren.apply(files, version.files.map(function (file) {
        return choice(file.id, file.name + ' · ' + size(file.size) + (file.here ? ' · in your library' : ''));
      }));
      section('by', [
        opened.type, opened.creator && 'by ' + opened.creator, version.base, version.date,
        compact.format(opened.downloads) + ' downloads'
      ].filter(Boolean).join(' · '));
      section('early', version.early ? 'Early access' + (version.earlyEnd ? ' until ' + version.earlyEnd : '') +
        '. Until then, only those who paid for it on Civitai can download it.' : '');
      section('words', version.words.join('\n'));
      section('changes', plainText(version.about));
      showFile();
    }

    function open(model) {
      opened = model;
      document.getElementById('civitai-name').textContent = model.name;
      dialog.querySelector('[data-civitai-page]').href = model.url;
      versions.replaceChildren.apply(versions, model.versions.map(function (version) {
        return choice(version.id, version.name + ' · ' + version.base);
      }));
      versions.value = firstVersion(model).id;
      section('about', plainText(model.about));
      showVersion();
      UI.openDialog(dialog);
      dialog.querySelector('.dialog-body').scrollTop = 0;
    }

    versions.addEventListener('change', showVersion);
    files.addEventListener('change', showFile);
    dialog.addEventListener('click', function (event) { if (event.target === dialog) UI.closeDialog(dialog); });
    download.addEventListener('click', function () {
      busy(download, async function () {
        problem.textContent = '';
        try {
          await Civitai.download({
            model: opened.id, version: current().id, file: currentFile().id, nsfw: nsfw.checked
          });
        } catch (error) {
          problem.textContent = error.message;
          return;
        }
        UI.closeDialog(dialog);
        poll();
      });
    });

    /* --- Downloads --- */
    /* They go on in the server, whether or not this page is open. */
    var rows = {};
    var timer = null;
    /* The newest request, as for the search. */
    var asked = 0;

    function isRunning(job) { return job.status === 'queued' || job.status === 'downloading'; }

    function makeRow(id) {
      var root = element('div', 'civitai-download');
      var text = element('div', 'civitai-download-text');
      var name = element('p', 'text-body-2 text-truncate');
      var note = element('p', 'text-caption text-muted');
      var bar = element('div', 'progress-linear');
      var fill = element('div', 'progress-bar');
      bar.setAttribute('role', 'progressbar');
      bar.setAttribute('aria-valuemin', '0');
      bar.setAttribute('aria-valuemax', '100');
      bar.append(fill);
      text.append(name, note, bar);
      var remove = element('button', 'button button-icon button-icon-sm');
      remove.type = 'button';
      remove.append(UI.icon('close', 'icon-sm'));
      remove.addEventListener('click', function () {
        Civitai.cancel(id).then(poll, fail);
      });
      root.append(text, remove);
      return { root: root, name: name, note: note, bar: bar, fill: fill, remove: remove, samples: [], status: '' };
    }

    /* Bytes each second, over the last few seconds. */
    function speed(row, job) {
      var now = Date.now();
      row.samples.push({ at: now, received: job.received });
      while (now - row.samples[0].at > 6000) row.samples.shift();
      var past = now - row.samples[0].at;
      return past ? Math.max(0, job.received - row.samples[0].received) * 1000 / past : 0;
    }

    function fillRow(row, job) {
      var percent = job.total ? Math.floor(job.received / job.total * 100) : 0;
      var rate = job.status === 'downloading' ? speed(row, job) : 0;
      row.name.textContent = job.name + ' · ' + job.version;
      row.note.textContent = {
        queued: 'Waiting for the one before it',
        downloading: percent + '% · ' + size(job.received) + ' of ' + size(job.total) +
          (rate ? ' · ' + (rate / 1e6).toFixed(1) + ' MB/s' : ''),
        done: 'Saved to ' + job.saved,
        failed: 'Failed. ' + job.error
      }[job.status];
      row.note.classList.toggle('text-danger', job.status === 'failed');
      row.bar.hidden = !isRunning(job);
      row.bar.setAttribute('aria-label', 'Download of ' + job.name);
      row.bar.setAttribute('aria-valuenow', percent);
      row.fill.style.width = percent + '%';
      var label = (isRunning(job) ? 'Cancel ' : 'Remove from list: ') + job.name;
      row.remove.setAttribute('aria-label', label);
      row.remove.title = isRunning(job) ? 'Cancel' : 'Remove from list';
    }

    /* Puts a finished file where it can be used. */
    async function finished(job) {
      UI.toast(job.name + ' is downloaded');
      found.forEach(function (model) {
        model.versions.forEach(function (version) {
          version.files.forEach(function (file) { if (file.id === job.file) file.here = true; });
        });
        showHere(model);
      });
      try {
        await refreshLibrary[job.kind]();
      } catch (error) {
        /* Forge reads its folders when it starts. */
        if (!error.offline) fail(error);
      }
    }

    function show(jobs) {
      var old = rows;
      rows = {};
      jobs.forEach(function (job) {
        var row = rows[job.id] = old[job.id] || makeRow(job.id);
        fillRow(row, job);
        /* Those that ended before the page opened are no news. */
        if (row.status && row.status !== job.status) {
          if (job.status === 'done') finished(job);
          if (job.status === 'failed') fail(new Error(job.name + ': ' + job.error));
        }
        row.status = job.status;
      });
      /* Newest first. Rows that stay are not moved, so they keep the focus. */
      Object.keys(old).forEach(function (id) { if (!rows[id]) old[id].root.remove(); });
      jobs.forEach(function (job) { if (!rows[job.id].root.parentNode) list.prepend(rows[job.id].root); });
      list.hidden = !jobs.length;
    }

    async function poll() {
      clearTimeout(timer);
      var request = ++asked;
      var wait = 5000;
      try {
        var jobs = (await Civitai.downloads()).downloads;
        if (request !== asked) return;
        show(jobs);
        wait = jobs.some(isRunning) ? 1000 : 0;
      } catch (error) {
        /* Tried again only if there is something to follow. */
        if (request !== asked) return;
        if (!Object.keys(rows).some(function (id) { return isRunning(rows[id]); })) wait = 0;
      }
      if (wait) timer = setTimeout(poll, wait);
    }
    poll();

    /* --- Starting --- */
    var saved = {};
    try { saved = JSON.parse(localStorage.getItem('generator-civitai')) || {}; } catch (e) {}
    each('.button', function (button) {
      if (saved.kind in NOUNS) button.setAttribute('aria-pressed', String(button.value === saved.kind));
    }, panel.querySelector('[data-civitai-kind]'));
    sort.value = saved.sort || '';
    if (sort.selectedIndex < 0) sort.value = '';
    nsfw.checked = saved.nsfw === true;

    async function start() {
      try {
        (await Civitai.bases()).bases.forEach(function (name) { base.append(choice(name, name)); });
        base.value = saved.base || '';
        if (base.selectedIndex < 0) base.value = '';
      } catch (error) {
        /* The search that follows says what is wrong. */
      }
      await run();
    }

    /* Nothing is asked of Civitai until the tab is opened. */
    var started = false;
    new MutationObserver(function () {
      if (panel.hidden) return;
      poll();
      if (started) return;
      started = true;
      start();
    }).observe(panel, { attributes: true, attributeFilter: ['hidden'] });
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
    var images = [];

    var PROMPTS = {
      single: ['Drop an image here, or click to browse', 'Choose an image'],
      multiple: ['Drop images here, or click to browse', 'Choose images'],
      folder: ['Click to choose a folder', 'Choose a folder']
    };

    function forget(image) { URL.revokeObjectURL(image.url); }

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
      root.dispatchEvent(new CustomEvent('imageschange', { detail: { count: images.length, images: images } }));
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
    /* For an image that comes from elsewhere on the page. */
    root.addEventListener('imageset', function (event) { add([event.detail]); });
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
