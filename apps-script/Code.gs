/**
 * Ponte com o Google Drive (conta controle@amels.com.br) — pasta BITIX CONTRATOS.
 * Publicar como App da Web: Executar como "Eu" / Quem tem acesso: "Qualquer pessoa".
 * Em Configurações do projeto > Propriedades do script, criar SECRET (mesmo valor do DRIVE_SECRET).
 */
var ROOT_ID = '1B6q5Y5WyjZRA6CE1xM4U6wD5XrpEKS4f'; // BITIX CONTRATOS

function doPost(e) {
  try {
    var body = JSON.parse(e.postData.contents);
    if (!autorizado(body)) return out({ ok: false, error: 'não autorizado' });
    if (body.action === 'upload') return out(upload(body));
    if (body.action === 'list') return out({ ok: true, files: listar() });
    if (body.action === 'get') return out(baixar(body.id));
    return out({ ok: false, error: 'ação desconhecida' });
  } catch (err) {
    return out({ ok: false, error: String(err) });
  }
}

function doGet() {
  return out({ ok: true, servico: 'drive-propostas' });
}

function out(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}

function autorizado(body) {
  var secret = PropertiesService.getScriptProperties().getProperty('SECRET');
  if (!secret) return false;
  if (body.secret && body.secret === secret) return true; // robô
  if (body.token) { // navegador (token curto gerado pelo site)
    var p = String(body.token).split('.');
    if (p.length !== 2 || Number(p[0]) < Date.now()) return false;
    return hex(Utilities.computeHmacSha256Signature(p[0], secret)) === p[1];
  }
  return false;
}

function hex(bytes) {
  return bytes.map(function (b) { var v = (b < 0 ? b + 256 : b).toString(16); return v.length === 1 ? '0' + v : v; }).join('');
}

function pasta(nome) {
  var root = DriveApp.getFolderById(ROOT_ID);
  nome = nome || 'OUTRAS';
  var it = root.getFoldersByName(nome);
  if (it.hasNext()) return it.next();
  var lock = LockService.getScriptLock(); // trava só para não criar a mesma pasta duas vezes
  lock.waitLock(30000);
  try {
    it = root.getFoldersByName(nome);
    return it.hasNext() ? it.next() : root.createFolder(nome);
  } finally {
    lock.releaseLock();
  }
}

function upload(b) {
  var dest = pasta(b.pasta);
  // evita duplicar: se já existe arquivo começando com "<numero> - " na pasta, devolve ele
  if (b.numero) {
    var q = 'title contains "' + String(b.numero).replace(/"/g, '') + ' - " and trashed = false';
    var ex = dest.searchFiles(q);
    while (ex.hasNext()) {
      var f0 = ex.next();
      if (f0.getName().indexOf(String(b.numero) + ' - ') === 0) {
        if (f0.getSize() > 0) return { ok: true, id: f0.getId(), url: f0.getUrl(), existia: true };
        f0.setTrashed(true); // arquivo vazio (envio com falha) -> substitui
      }
    }
  }
  var blob = Utilities.newBlob(Utilities.base64Decode(b.base64), 'application/pdf', b.nome);
  var f = dest.createFile(blob);
  return { ok: true, id: f.getId(), url: f.getUrl(), existia: false };
}

function listar() {
  var res = [];
  var root = DriveApp.getFolderById(ROOT_ID);
  (function walk(folder, nome) {
    var fs = folder.getFilesByType('application/pdf');
    while (fs.hasNext()) {
      var f = fs.next();
      res.push({ id: f.getId(), nome: f.getName(), pasta: nome, tamanho: f.getSize(), url: f.getUrl() });
    }
    var sub = folder.getFolders();
    while (sub.hasNext()) { var s = sub.next(); walk(s, s.getName()); }
  })(root, '');
  return res;
}

function baixar(id) {
  var f = DriveApp.getFileById(id);
  // garante que está dentro da BITIX CONTRATOS
  var ok = false, ps = f.getParents();
  while (ps.hasNext()) { var p = ps.next(); if (p.getId() === ROOT_ID) ok = true; var pp = p.getParents(); while (pp.hasNext()) if (pp.next().getId() === ROOT_ID) ok = true; }
  if (!ok) return { ok: false, error: 'fora da pasta' };
  return { ok: true, nome: f.getName(), base64: Utilities.base64Encode(f.getBlob().getBytes()) };
}
