/* The wildcards and the tags for completion. Forge has no API for these, so they
   come from the server this page is on, backend/server.py. script.js calls
   window.Files and shows what comes back. */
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
      'Wildcards and tags need the page to be served by backend/server.py');
    /* The file is not the one that was opened. */
    error.conflict = response.status === 409;
    throw error;
  }

  function address(path) { return '/api/wildcard?' + new URLSearchParams({ path: path }); }

  window.Files = {
    /* { files: paths of text files, structured: names inside .yaml files } */
    wildcards: function () { return request('/api/wildcards'); },
    /* { text, version } */
    read: function (path) { return request(address(path)); },
    /* { version }. With null for the version, it saves over any other change. */
    save: function (path, text, version) {
      return request(address(path), {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: text, version: version })
      });
    },
    /* { keep: faces that keep their underscore, tags: [name, count, aliases] } */
    tags: function () { return request('/api/tags'); }
  };
})();
