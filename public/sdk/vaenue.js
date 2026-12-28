/*!
 * Vaenue browser SDK v1.0
 * - Vaenue.Client: small wrapper around /api/v1 with an API key.
 * - Vaenue.initEmbeds(): turns <div data-vaenue-embed data-code="k4m2p9"></div>
 *   into an audio-first Vaenue room iframe.
 * Load it with: <script src="https://vaenue.org/sdk/vaenue.js" async></script>
 */
(function (root) {
  'use strict';

  function cleanBase(baseUrl) {
    return String(baseUrl || 'https://vaenue.org').replace(/\/+$/, '');
  }

  function VaenueClient(options) {
    if (!(this instanceof VaenueClient)) return new VaenueClient(options);
    options = options || {};
    this.apiKey = options.apiKey || '';
    this.baseUrl = cleanBase(options.baseUrl);
  }

  VaenueClient.prototype.request = function (method, path, body) {
    var headers = { Accept: 'application/json' };
    if (this.apiKey) headers.Authorization = 'Bearer ' + this.apiKey;
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    return fetch(this.baseUrl + path, {
      method: method,
      headers: headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    }).then(function (res) {
      return res.json().catch(function () { return {}; }).then(function (data) {
        if (!res.ok) {
          var err = new Error(data.error || ('Request failed with HTTP ' + res.status));
          err.status = res.status;
          err.data = data;
          throw err;
        }
        return data;
      });
    });
  };

  VaenueClient.prototype.listVenues = function () { return this.request('GET', '/api/v1/venues'); };
  VaenueClient.prototype.createVenue = function (input) { return this.request('POST', '/api/v1/venues', input || {}); };
  VaenueClient.prototype.listSessions = function () { return this.request('GET', '/api/v1/sessions'); };
  VaenueClient.prototype.createSession = function (input) { return this.request('POST', '/api/v1/sessions', input || {}); };
  VaenueClient.prototype.getSession = function (code) { return this.request('GET', '/api/v1/sessions/' + encodeURIComponent(code)); };
  VaenueClient.prototype.getAttendance = function (code) { return this.request('GET', '/api/v1/sessions/' + encodeURIComponent(code) + '/attendance'); };
  VaenueClient.prototype.getUsage = function () { return this.request('GET', '/api/v1/usage'); };

  function mountEmbed(el, options) {
    if (!el || el.getAttribute('data-vaenue-mounted') === '1') return null;
    options = options || {};
    var code = String(options.code || el.getAttribute('data-code') || el.getAttribute('data-vaenue-embed') || '').trim();
    if (!code) return null;
    var base = cleanBase(options.baseUrl || el.getAttribute('data-base') || 'https://vaenue.org');
    var height = Number(options.height || el.getAttribute('data-height')) || 640;
    var iframe = document.createElement('iframe');
    iframe.src = base + '/join/' + encodeURIComponent(code) + '?embed=1';
    iframe.title = options.title || el.getAttribute('data-title') || 'Vaenue audio room';
    iframe.setAttribute('allow', 'microphone; camera; display-capture; autoplay; fullscreen');
    iframe.setAttribute('allowfullscreen', '');
    iframe.setAttribute('loading', 'lazy');
    iframe.style.width = '100%';
    iframe.style.height = height + 'px';
    iframe.style.maxHeight = '100vh';
    iframe.style.border = '0';
    iframe.style.borderRadius = '14px';
    iframe.style.background = '#07090f';
    el.setAttribute('data-vaenue-mounted', '1');
    el.appendChild(iframe);
    return iframe;
  }

  function initEmbeds(scope) {
    var nodes = (scope || document).querySelectorAll('[data-vaenue-embed]');
    var out = [];
    for (var i = 0; i < nodes.length; i++) {
      // data-vaenue-embed can be a room code, or an empty marker with data-code.
      var node = nodes[i];
      var val = node.getAttribute('data-vaenue-embed');
      var code = node.getAttribute('data-code') || (val && val !== 'true' && val !== '1' ? val : '');
      if (!code) continue;
      var frame = mountEmbed(node, { code: code });
      if (frame) out.push(frame);
    }
    return out;
  }

  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', function () { initEmbeds(); });
    else initEmbeds();
  }

  root.Vaenue = { Client: VaenueClient, mountEmbed: mountEmbed, initEmbeds: initEmbeds };
  if (typeof module !== 'undefined' && module.exports) module.exports = root.Vaenue;
})(typeof window !== 'undefined' ? window : globalThis);
