/* Everything the page asks of sd-webui-forge-neo. It knows nothing of the page:
   script.js calls window.Forge and shows what comes back.

   Forge has to run with --api, and with --listen to be reached from another
   device. It lets a page in only if the page and Forge have the same host name,
   so the address is taken from the page's own. */
(function () {
  'use strict';

  /* Forge listens on IPv4 only, and a browser tries "localhost" as IPv6 first,
     which costs a fifth of a second on each connection. */
  var host = location.hostname;
  if (!host || host === 'localhost') host = '127.0.0.1';

  /* Forge's address. Its port is in config.toml, which backend/server.py reads. */
  var found = null;
  async function base() {
    if (!found) {
      var answer;
      try {
        answer = await (await fetch('/api/forge')).json();
      } catch (e) {
        throw new Error('No answer from backend/server.py. If it was updated, start it again');
      }
      found = 'http://' + host + ':' + answer.port;
    }
    return found;
  }

  /* --- Requests --------------------------------------------------------------- */
  /* Forge words an error in one of several fields. A request it finds invalid
     gets a list of what is wrong. */
  function reason(status, text) {
    var body = null;
    try { body = JSON.parse(text); } catch (e) {}
    if (!body) return 'Forge answered with error ' + status;
    if (Array.isArray(body.detail)) {
      return body.detail.map(function (item) { return (item.loc || []).slice(-1) + ': ' + item.msg; }).join(', ');
    }
    return body.detail || body.message || body.errors || body.error || 'Forge answered with error ' + status;
  }

  async function request(path, options) {
    var forge = await base();
    var response;
    try {
      response = await fetch(forge + path, options);
    } catch (e) {
      var error = new Error('No answer from Forge at ' + forge);
      error.offline = true;
      throw error;
    }
    if (!response.ok) throw new Error(reason(response.status, await response.text()));
    return response;
  }

  async function get(path) { return (await request(path)).json(); }

  async function post(path, body) {
    return (await request(path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body || {})
    })).json();
  }

  /* Forge takes an image as a data URL. */
  function dataURL(file) {
    return new Promise(function (resolve, reject) {
      var reader = new FileReader();
      reader.onload = function () { resolve(reader.result); };
      reader.onerror = function () { reject(new Error('Could not read ' + file.name)); };
      reader.readAsDataURL(file);
    });
  }

  function parseHTML(html) { return new DOMParser().parseFromString(html || '', 'text/html'); }

  /* --- Lists ------------------------------------------------------------------ */
  function stem(path) { return path.split(/[\\/]/).pop().replace(/\.[^.]+$/, ''); }

  function folderOf(path) { return path.split(/[\\/]/).slice(0, -1).join('/'); }

  /* Forge adds a hash to a checkpoint's title once it has worked one out, and
     knows the checkpoint by the bare title all along. */
  function bareTitle(title) { return (title || '').replace(/ \[[0-9a-f]{10}\]$/, ''); }

  async function checkpoints() {
    return (await get('/sdapi/v1/sd-models')).map(function (model) {
      var name = bareTitle(model.title);
      /* Forge does not say which base model a checkpoint is for. */
      return { name: name, title: stem(name), folder: folderOf(name), base: '' };
    });
  }

  function loraBase(metadata) {
    var text = [metadata.ss_base_model_version, metadata['modelspec.architecture']].join(' ').toLowerCase();
    if (/sdxl|stable-diffusion-xl/.test(text)) return 'SDXL';
    if (/flux/.test(text)) return 'Flux';
    if (/sd_v1|sd_1\.5|stable-diffusion-v1/.test(text)) return 'SD 1.5';
    return '';
  }

  async function loras() {
    return (await get('/sdapi/v1/loras')).map(function (lora) {
      /* The path is a full one. The part below the Lora folder is wanted. */
      var below = /[\\/]lora[\\/](.*)$/i.exec(lora.path);
      return {
        name: lora.name,
        title: lora.name,
        folder: below ? folderOf(below[1]) : '',
        base: loraBase(lora.metadata || {})
      };
    });
  }

  /* VAEs and text encoders. */
  async function modules() {
    return (await get('/sdapi/v1/sd-modules')).map(function (module) {
      return { value: module.filename, label: module.model_name };
    });
  }

  async function samplers() {
    return (await get('/sdapi/v1/samplers')).map(function (sampler) {
      return { value: sampler.name, label: sampler.name };
    });
  }

  async function schedulers() {
    return (await get('/sdapi/v1/schedulers')).map(function (scheduler) {
      return { value: scheduler.label, label: scheduler.label };
    });
  }

  /* What Hires. fix can upscale with: the latent modes, then the upscalers that
     work on the image itself. */
  async function upscalers() {
    var lists = await Promise.all([get('/sdapi/v1/latent-upscale-modes'), get('/sdapi/v1/upscalers')]);
    return lists[0].concat(lists[1]).map(function (upscaler) {
      return { value: upscaler.name, label: upscaler.name };
    });
  }

  /* What is picked in Forge itself. */
  async function current() {
    var options = await get('/sdapi/v1/options');
    return { checkpoint: bareTitle(options.sd_model_checkpoint), modules: options.forge_additional_modules || [] };
  }

  /* The address of a card's preview image, or '' if it has none. No list holds
     it, so it is taken from the card that Forge draws for its own page. */
  async function preview(page, name) {
    var card = await get('/sd_extra_networks/get-single-card?' +
      new URLSearchParams({ page: page, tabname: 'txt2img', name: name }));
    var image = parseHTML(card.html).querySelector('img.preview');
    return image ? await base() + '/' + image.getAttribute('src').replace(/^\.?\//, '') : '';
  }

  /* --- Generating --------------------------------------------------------------- */
  var TYPES = { iVBOR: 'png', '/9j/': 'jpeg', UklGR: 'webp' };

  /* The file as Forge made it, with the metadata inside. */
  function toBlob(base64) {
    var start = Object.keys(TYPES).filter(function (start) { return base64.indexOf(start) === 0; })[0];
    var bytes = Uint8Array.from(atob(base64), function (char) { return char.charCodeAt(0); });
    return new Blob([bytes], { type: 'image/' + (TYPES[start] || 'png') });
  }

  /* Settles once every task that was stopped has ended. */
  var stopped = Promise.resolve();

  /* Starts a task, and returns its id, a promise of its images and a function
     that stops it. "kind" is txt2img or img2img. The checkpoint and modules go with each
     request and are not set as Forge's own options, since that would rewrite its
     config.json and change what is picked in its page. */
  function generate(kind, settings, models) {
    var task = 'generator-' + Date.now() + '-' + Math.random().toString(36).slice(2);
    var before = stopped;
    var canceled = false;

    async function run() {
      /* An interrupt meant for the last task must not hit this one. */
      await before;
      return canceled ? [] : makeImages(kind, task, settings, models);
    }

    var images = run();
    return {
      task: task,
      images: images,
      stop: function () {
        canceled = true;
        stopped = Promise.all([stopped, interrupt(task, images)]);
      }
    };
  }

  async function makeImages(kind, task, settings, models) {
    var override = { forge_additional_modules: models.modules };
    if (models.checkpoint) override.sd_model_checkpoint = models.checkpoint;
    var result = await post('/sdapi/v1/' + kind, Object.assign({
      force_task_id: task,
      /* Forge saves to its own output folder, as its settings say. */
      save_images: true,
      override_settings: override,
      override_settings_restore_afterwards: true
    }, settings));
    var info = JSON.parse(result.info);
    /* A grid comes before the images, and what an extension adds after them. */
    var first = info.index_of_first_image || 0;
    return result.images.slice(first, first + info.all_seeds.length).map(function (image, index) {
      return { blob: toBlob(image), seed: info.all_seeds[index] };
    });
  }

  /* How one task is doing. "seen" is the id of the last preview received, so
     that the same one is not sent twice. */
  function progress(task, seen) {
    return post('/internal/progress', { id_task: task, id_live_preview: seen, live_preview: true });
  }

  /* Has Forge drop a task, and settles once it has ended. Forge stops whatever
     it is working on, which may be someone else's task, so for one that is still
     in the queue this waits for its turn. */
  async function interrupt(task, images) {
    var ended = false;
    var end = images.catch(function () {}).then(function () { ended = true; });
    while (!ended) {
      try {
        var now = await post('/internal/progress', { id_task: task, live_preview: false });
        if (now.active && !ended) {
          await post('/sdapi/v1/interrupt');
          break;
        }
      } catch (error) { /* Tried again, for as long as the task is there. */ }
      await new Promise(function (resolve) { setTimeout(resolve, 250); });
    }
    await end;
  }

  /* Frees the VRAM that the checkpoint, VAE and text encoders take up. The next
     image loads them again. Forge would do this in the middle of an image too,
     and spoil it, so this looks first. */
  async function unloadModels() {
    var state = (await get('/sdapi/v1/progress?skip_current_image=true')).state;
    var waiting = (await get('/internal/pending-tasks')).size;
    if (state.job || waiting) throw new Error('Forge is busy. Unload once it has finished.');
    await post('/sdapi/v1/unload-checkpoint');
  }

  async function pngInfo(file) {
    return (await post('/sdapi/v1/png-info', { image: await dataURL(file) })).info || '';
  }

  /* --- Tagger --------------------------------------------------------------------- */
  /* The WD14 tagger extension has an API of its own, but asking it to tag an
     image always fails: its TaggerInterrogateRequest has lost the "image" field.
     So this goes the way the extension's own tab does, through Gradio. That also
     applies the threshold and the other settings of that tab. */
  var TAG = 'on_interrogate_image_submit';
  /* What Gradio expects, in order: the image, the interrogator, then the
     settings, which are sent as they are. */
  var tagInputs = null;

  async function interrogators() {
    var config = await get('/config');
    var call = config.dependencies.filter(function (entry) { return entry.api_name === TAG; })[0];
    if (!call) throw new Error('Forge has no WD14 tagger extension');
    var inputs = call.inputs.map(function (id) {
      return config.components.filter(function (component) { return component.id === id; })[0].props;
    });
    tagInputs = inputs.map(function (props) { return props.value === undefined ? null : props.value; });
    return inputs[1].choices.map(function (choice) { return { label: choice[0], value: choice[1] }; });
  }

  async function interrogate(file, model) {
    var form = new FormData();
    form.append('files', file);
    var path = (await (await request('/upload', { method: 'POST', body: form })).json())[0];

    var data = tagInputs.slice();
    data[0] = { path: path, meta: { _type: 'gradio.FileData' } };
    data[1] = model;
    var call = await post('/call/' + TAG, { data: data });

    /* A stream of events, which ends with the result. */
    var events = await (await request('/call/' + TAG + '/' + call.event_id)).text();
    var done = /event: complete\r?\ndata: (.*)/.exec(events);
    if (!done) throw new Error('The tagger failed. Forge\'s console says why.');
    var output = JSON.parse(done[1]);
    /* The tags come as links, separated by commas. */
    if (output[1] !== null) return parseHTML(output[1]).body.textContent;
    var message = parseHTML(output[6]);
    message.querySelectorAll('.performance, .vram').forEach(function (element) { element.remove(); });
    throw new Error(message.body.textContent.trim() || 'The tagger gave no tags');
  }

  window.Forge = {
    checkpoints: checkpoints,
    loras: loras,
    modules: modules,
    samplers: samplers,
    schedulers: schedulers,
    upscalers: upscalers,
    current: current,
    preview: preview,
    /* These have Forge look at its folders again. */
    refreshCheckpoints: function () { return post('/sdapi/v1/refresh-checkpoints'); },
    refreshModules: function () { return post('/sdapi/v1/refresh-vae'); },
    refreshLoras: function () { return post('/sdapi/v1/refresh-loras'); },
    dataURL: dataURL,
    generate: generate,
    progress: progress,
    unloadModels: unloadModels,
    pngInfo: pngInfo,
    interrogators: interrogators,
    interrogate: interrogate,
    unloadInterrogators: function () { return post('/tagger/v1/unload-interrogators'); }
  };
})();
