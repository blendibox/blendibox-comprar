// Serviço em segundo plano da vitrine do Smart Hub (Smart Hub Preview).
//
// Dois jeitos de rodar:
//  1. Chamado pelo app (src/preview.js) com a vitrine já montada: só repassa
//     para a TV com setPreviewData.
//  2. Chamado pelo próprio sistema da TV (de tempos em tempos, com o app
//     fechado): pede ao Worker do Compare Ofertas a vitrine desta TV — com os
//     preços que a rotina diária conferiu — e atualiza.
// Em qualquer caso encerra logo em seguida, como pede a Samsung.
var WORKER = 'https://blendibox-newsletter.blendibox.workers.dev'

function log(msg) {
  console.log('[CompareOfertas preview] ' + msg)
}

function finish() {
  try {
    tizen.application.getCurrentApplication().exit()
  } catch (e) {}
}

// mesma conta de tv-app/src/sync.js (hashId)
function imul(a, b) {
  var ah = (a >>> 16) & 0xffff
  var al = a & 0xffff
  var bh = (b >>> 16) & 0xffff
  var bl = b & 0xffff
  return (al * bl + (((ah * bl + al * bh) << 16) >>> 0)) | 0
}
function hashId(text) {
  var seeds = [0x811c9dc5, 0x01000193, 0x9e3779b9, 0x85ebca6b]
  var out = ''
  for (var k = 0; k < seeds.length; k++) {
    var h = seeds[k] >>> 0
    var s = 'compare-ofertas-tv:' + k + ':' + text
    for (var i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i)
      h = imul(h, 0x01000193) >>> 0
    }
    out += ('0000000' + h.toString(16)).slice(-8)
  }
  return out
}

function setPreview(json) {
  webapis.preview.setPreviewData(
    json,
    function () {
      log('vitrine atualizada')
      finish()
    },
    function (err) {
      log('erro ao atualizar: ' + JSON.stringify(err))
      finish()
    }
  )
}

function fetchFromWorker() {
  var duid = null
  try {
    duid = webapis.productinfo.getDuid()
  } catch (e) {}
  if (!duid) return finish()
  var url = WORKER + '/tv/preview?d=' + hashId(duid)
  var https = require('https')
  var req = https.get(url, function (res) {
    var body = ''
    res.on('data', function (c) {
      body += c
    })
    res.on('end', function () {
      try {
        var data = JSON.parse(body)
        if (res.statusCode === 200 && data.sections && data.sections.length) return setPreview(JSON.stringify(data))
      } catch (e) {}
      finish()
    })
  })
  req.on('error', function () {
    finish()
  })
  req.setTimeout(20000, function () {
    req.abort()
    finish()
  })
}

module.exports.onStart = function () {
  log('start')
}

module.exports.onRequest = function () {
  try {
    var req = tizen.application.getCurrentApplication().getRequestedAppControl()
    var data = (req && req.appControl && req.appControl.data) || []
    var fromApp = false
    var preview = null
    for (var i = 0; i < data.length; i++) {
      if (data[i].key === 'caller' && data[i].value[0] === 'ForegroundApp') fromApp = true
      if (data[i].key === 'preview') preview = data[i].value[0]
    }
    if (fromApp && preview) return setPreview(preview)
    // chamado pelo sistema: busca no Worker
    fetchFromWorker()
  } catch (e) {
    log('falha: ' + e)
    finish()
  }
}

module.exports.onExit = function () {
  log('exit')
}
