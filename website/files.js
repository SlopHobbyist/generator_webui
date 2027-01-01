/* The wildcards, the tags for completion, and Civitai. Forge has no API for these,
   so they come from the server this page is on, backend/server.py. script.js calls
   window.Files and window.Civitai, and shows what comes back. */
(function () {
  'use strict';

  async function request(path, options) {
    var response;
    try {
      response = await fetch(path, options);
    } catch (e) {
      throw new Error('No answer from backend/server.py');
    }
    var body = await response.json().catch(function () { return null; });
    if (response.ok && body) return body;
    var error = new Error(body && body.error ? body.error :
      'This needs the page to be served by backend/server.py. If it was updated, start it again.');
    /* The file is not the one that was opened. */
    error.conflict = response.status === 409;
    throw error;
  }

  function address(path) { return '/api/wildcard?' + new URLSearchParams({ path: path }); }

  function send(method, path, body) {
    return request(path, {
      method: method,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    });
  }

  window.Files = {
    /* { files: paths of text files, structured: names inside .yaml files } */
    wildcards: function () { return request('/api/wildcards'); },
    /* { text, version } */
    read: function (path) { return request(address(path)); },
    /* { version }. With null for the version, it saves over any other change. */
    save: function (path, text, version) {
      return send('PUT', address(path), { text: text, version: version });
    },
    /* { keep: faces that keep their underscore, tags: [name, count, aliases] } */
    tags: function () { return request('/api/tags'); }
  };

  window.Civitai = {
    /* { bases: names of base models } */
    bases: function () { return request('/api/civitai/bases'); },
    /* Takes { text, kind, base, sort, nsfw, cursor }. Returns { models, cursor,
       version }: the cursor gets more, and the version is the one that a link or
       a hash was for. backend/civitai.py has what is in a model. */
    search: function (wanted) { return request('/api/civitai/search?' + new URLSearchParams(wanted)); },
    /* Takes { model, version, file, nsfw }, all but the last of them numbers. */
    download: function (wanted) { return send('POST', '/api/civitai/download', wanted); },
    /* Also takes one that has ended off the list. */
    cancel: function (id) { return send('POST', '/api/civitai/cancel', { id: id }); },
    downloads: function () { return request('/api/civitai/downloads'); }
  };
})();
