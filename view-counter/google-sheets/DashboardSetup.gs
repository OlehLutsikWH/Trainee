/**
 * Дашборд, що сам підхоплює нові рядки.
 *
 * Для таблиці, де поруч із колонками A–L (№ … Короткий контекст) є службові колонки
 * «Рік», «Місяць», «Група проєктів», «Група джерел», «Група рівнів», «Ключ джерела»,
 * «Враховано (1/0)», «Примітка щодо дати / дубля», «Ключ URL», «Перше джерело за рік»,
 * а дашборд рахує за ними формулами COUNTIFS/SUMIFS.
 *
 * Меню «📊 Перегляди → Налаштувати дашборд» (один раз):
 *  1. Формули на всіх аркушах, що посилаються на аркуш даних як $M$2:$M$237,
 *     стають відкритими ($M$2:$M) — нові рядки рахуються.
 *  2. Створює аркуш «Довідники» (проєкт → група, тип джерела → група, рівень → група)
 *     з наявних рядків. Його можна правити вручну.
 *  3. Порожні службові колонки нових рядків заповнює формулами. Наявні значення не змінює.
 *  4. Нові проєкти й джерела дописує в списки на «Дашборді» та «Джерелах».
 *
 * Далі все відбувається само: при вставці рядка і в меню «Оновити дані».
 */

var DASH = {
  LISTS_SHEET: 'Довідники',
  // Групи, які видно з заголовка / контексту, а не з назви проєкту (лише для проєкту GENERIC_PROJECT)
  GENERIC_PROJECT: 'Загальне',
  TEXT_GROUPS: [['антаркт|вернадськ', 'Антарктида']],
  SOCIAL: 't\\.me|telegram\\.me|youtu\\.be|youtube\\.com|instagram\\.com|facebook\\.com|fb\\.com|tiktok\\.com|threads\\.net|x\\.com|twitter\\.com',
};

/** Меню «Налаштувати дашборд». */
function setupDashboard() {
  var sheet = dashDataSheet_();
  if (!sheet) {
    toast_('Не знайшов аркуша з колонками «URL», «Перегляди» і «Рік». Відкрийте аркуш з виходами й запустіть ще раз.');
    return;
  }
  var ss = sheet.getParent();
  PropertiesService.getDocumentProperties().setProperty('sheetName', sheet.getName());
  var widened = widenRanges_(ss, sheet.getName());
  buildLists_(ss, sheet);
  var filled = fillHelperRows_(sheet);
  if (!ScriptApp.getProjectTriggers().some(function (t) { return t.getHandlerFunction() === 'handleEdit'; })) {
    ScriptApp.newTrigger('handleEdit').forSpreadsheet(ss).onEdit().create();
  }
  var msg = 'Дашборд налаштовано: розширено формул — ' + widened + ', заповнено нових рядків — ' + filled +
    '. Групи можна правити на аркуші «' + DASH.LISTS_SHEET + '».';
  Logger.log(msg);
  toast_(msg);
}

/** Аркуш даних: збережений у налаштуваннях або перший, де є URL, Перегляди і Рік. */
function dashDataSheet_() {
  var ss = SpreadsheetApp.getActive();
  var saved = PropertiesService.getDocumentProperties().getProperty('sheetName');
  var candidates = [ss.getActiveSheet()].concat(ss.getSheets());
  if (saved && ss.getSheetByName(saved)) candidates.unshift(ss.getSheetByName(saved));
  for (var i = 0; i < candidates.length; i++) {
    var cols = dashColumns_(candidates[i]);
    if (cols) return candidates[i];
  }
  return null;
}

/** Номери колонок даних і службових колонок або null, якщо службових колонок немає. */
function dashColumns_(sheet) {
  var base = findColumns_(sheet);
  if (!base.url || !base.views) return null;
  var header = sheet.getRange(base.headerRow, 1, 1, sheet.getLastColumn()).getValues()[0];
  var rules = {
    number: /^№$/, project: /^проєкт/, title: /^заголовок/, source: /^джерело$/, url: /^(url|посилання)$/,
    date: /^дата$/, type: /^тип джерела/, level: /^рівень$/, context: /контекст/,
    year: /^рік$/, month: /^місяць$/, pgroup: /^група проєкт/, sgroup: /^група джерел/, lgroup: /^група рівн/,
    skey: /^ключ джерела/, counted: /^враховано/, note: /^примітка щодо дати/, ukey: /^ключ url/, first: /^перше джерело/,
  };
  var cols = { headerRow: base.headerRow };
  header.forEach(function (h, i) {
    var text = String(h).trim().toLowerCase();
    Object.keys(rules).forEach(function (k) { if (!cols[k] && rules[k].test(text)) cols[k] = i + 1; });
  });
  return cols.year && cols.counted && cols.date ? cols : null;
}

function colLetter_(n) {
  var s = '';
  for (; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + (n - 1) % 26) + s;
  return s;
}

/** 'Аркуш'!$M$2:$M$237 → 'Аркуш'!$M$2:$M на всіх аркушах, крім аркуша даних. */
function widenRanges_(ss, dataName) {
  var esc = function (t) { return t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); };
  var names = [esc("'" + dataName.replace(/'/g, "''") + "'")];
  if (/^[A-Za-z0-9_]+$/.test(dataName)) names.push(esc(dataName));
  var re = new RegExp('((?:' + names.join('|') + ')!\\$?[A-Z]{1,3}\\$?\\d+:\\$?[A-Z]{1,3})\\$?\\d+', 'g');
  var count = 0;
  ss.getSheets().forEach(function (sh) {
    if (sh.getName() === dataName || !sh.getLastRow() || !sh.getLastColumn()) return;
    var range = sh.getRange(1, 1, sh.getLastRow(), sh.getLastColumn());
    var formulas = range.getFormulas();
    formulas.forEach(function (row, r) {
      row.forEach(function (f, c) {
        if (!f) return;
        var wide = f.replace(re, '$1');
        if (wide !== f) {
          sh.getRange(r + 1, c + 1).setFormula(wide);
          count++;
        }
      });
    });
  });
  return count;
}

/** Аркуш «Довідники»: три таблиці відповідностей; дописує лише нові ключі, ручні правки зберігає. */
function buildLists_(ss, sheet) {
  var cols = dashColumns_(sheet);
  var lists = ss.getSheetByName(DASH.LISTS_SHEET);
  if (!lists) {
    lists = ss.insertSheet(DASH.LISTS_SHEET);
    lists.getRange(1, 1, 1, 8).setValues([['Проєкт', 'Група проєктів', '', 'Тип джерела', 'Група джерел', '', 'Рівень', 'Група рівнів']])
      .setFontWeight('bold');
    lists.setFrozenRows(1);
  }
  var last = sheet.getLastRow();
  var data = last > cols.headerRow ? sheet.getRange(cols.headerRow + 1, 1, last - cols.headerRow, sheet.getLastColumn()).getValues() : [];
  var textRe = new RegExp(DASH.TEXT_GROUPS.map(function (g) { return g[0]; }).join('|'), 'i');
  [[cols.project, cols.pgroup, 1], [cols.type, cols.sgroup, 4], [cols.level, cols.lgroup, 7]]
    .forEach(function (spec) {
      if (!spec[0] || !spec[1]) return;
      var votes = {};
      data.forEach(function (r) {
        var key = String(r[spec[0] - 1]).trim();
        var group = String(r[spec[1] - 1]).trim();
        if (!key || !group || (spec[2] === 1 && key === DASH.GENERIC_PROJECT && textRe.test(r.join(' ')) && DASH.TEXT_GROUPS.some(function (g) { return g[1] === group; }))) return;
        votes[key] = votes[key] || {};
        votes[key][group] = (votes[key][group] || 0) + 1;
      });
      var pairs = Object.keys(votes).map(function (k) {
        var best = Object.keys(votes[k]).sort(function (a, b) { return votes[k][b] - votes[k][a]; })[0];
        return [k, best];
      });
      var height = Math.max(lists.getLastRow() - 1, 0);
      var known = {};
      if (height) lists.getRange(2, spec[2], height, 1).getValues().forEach(function (v) { if (v[0] !== '') known[String(v[0]).trim().toLowerCase()] = true; });
      var fresh = pairs.filter(function (p) { return !known[p[0].toLowerCase()]; });
      if (!fresh.length) return;
      var start = 2;
      if (height) {
        var colValues = lists.getRange(2, spec[2], height, 1).getValues();
        for (var i = colValues.length - 1; i >= 0; i--) if (colValues[i][0] !== '') { start = i + 3; break; }
      }
      lists.getRange(start, spec[2], fresh.length, 2).setValues(fresh);
    });
}

/**
 * Заповнює формулами службові колонки рядків, де вони порожні, а дані є.
 * Повертає кількість заповнених рядків. На аркушах без службових колонок нічого не робить.
 */
function fillHelperRows_(sheet) {
  var cols = dashColumns_(sheet);
  if (!cols) return 0;
  var last = sheet.getLastRow();
  if (last <= cols.headerRow) return 0;
  var first = cols.headerRow + 1;
  if (cols.url) cleanUrlCells_(sheet, first, last - cols.headerRow, cols.url);
  var data = sheet.getRange(first, 1, last - cols.headerRow, sheet.getLastColumn()).getValues();
  var L = {};
  Object.keys(cols).forEach(function (k) { if (k !== 'headerRow') L[k] = colLetter_(cols[k]); });
  var lists = "'" + DASH.LISTS_SHEET + "'!";
  var filled = 0;

  data.forEach(function (r, i) {
    var row = first + i;
    var hasData = (cols.url && r[cols.url - 1] !== '') || (cols.title && r[cols.title - 1] !== '');
    if (!hasData || r[cols.year - 1] !== '') return;
    var c = function (k) { return '$' + L[k] + row; };
    var f = {};
    f.year = '=IF(' + c('date') + '="",YEAR(TODAY()),IFERROR(YEAR(' + c('date') + '),YEAR(TODAY())))';
    if (L.month) f.month = '=IF(' + c('date') + '="",0,IFERROR(MONTH(' + c('date') + '),0))';
    if (L.pgroup && L.project) {
      var text = 'LOWER(' + c('project') + (L.title ? '&" "&' + c('title') : '') + (L.context ? '&" "&' + c('context') : '') + ')';
      var byText = DASH.TEXT_GROUPS.reduce(function (acc, g) {
        return 'IF(AND(TRIM(' + c('project') + ')="' + DASH.GENERIC_PROJECT + '",REGEXMATCH(' + text + ',"' + g[0] + '")),"' + g[1] + '",' + acc + ')';
      }, 'IFERROR(VLOOKUP(TRIM(' + c('project') + '),' + lists + '$A:$B,2,FALSE),TRIM(' + c('project') + '))');
      f.pgroup = '=' + byText;
    }
    if (L.sgroup && L.type) {
      var t = 'LOWER(' + c('type') + ')';
      f.sgroup = '=IFERROR(VLOOKUP(TRIM(' + c('type') + '),' + lists + '$D:$E,2,FALSE),' +
        'IF(REGEXMATCH(' + t + ',"соц|telegram|youtube|facebook|instagram|tiktok|threads|twitter|подкаст|власний"),"Соцмережі та подкасти",' +
        'IF(REGEXMATCH(' + t + ',"агрегат"),"Агрегатори",IF(REGEXMATCH(' + t + ',"поді"),"Подієві платформи",' +
        'IF(REGEXMATCH(' + t + ',"медіа|агент|радіо|тб|преса|журнал|газет|новин"),"Медіа та інформагентства","Партнерські та інші сайти")))))';
    }
    if (L.lgroup) {
      var lv = L.level ? 'LOWER(' + c('level') + ')' : '""';
      f.lgroup = '=' + (L.level ? 'IFERROR(VLOOKUP(TRIM(' + c('level') + '),' + lists + '$G:$H,2,FALSE),' : '(') +
        'IF(REGEXMATCH(' + lv + ',"міжнар"),"Міжнародний",IF(REGEXMATCH(' + lv + ',"регіон|локал|міськ|обласн"),"Регіональний / локальний",' +
        'IF(REGEXMATCH(' + lv + ',"націон|всеукр"),"Національний","Не визначено"))))';
    }
    if (L.skey && L.url) {
      var host = 'REGEXEXTRACT(LOWER(TRIM(' + c('url') + ')),"^(?:https?://)?(?:www\\.|m\\.)?([^/?#]+)")';
      var name = L.source ? 'LOWER(TRIM(' + c('source') + '))' : host;
      f.skey = '=IF(' + c('url') + '="",' + name + ',IFERROR(IF(REGEXMATCH(' + host + ',"^(' + DASH.SOCIAL + ')$"),' +
        name + ',' + host + '),' + name + '))';
    }
    if (L.ukey && L.url) {
      f.ukey = '=IFERROR(REGEXREPLACE(REGEXREPLACE(REGEXREPLACE(TRIM(' + c('url') + '),"(?i)^https?://(www\\.)?",""),"#.*$",""),"/+(\\?|$)","$1"),"")';
    }
    if (L.counted) {
      f.counted = L.ukey
        ? '=IF(' + c('ukey') + '="",1,IF(SUMPRODUCT(--($' + L.ukey + '$' + first + ':$' + L.ukey + row + '=' + c('ukey') + '))=1,1,0))'
        : '=1';
    }
    if (L.note && L.counted) f.note = '=IF(' + c('counted') + '=1,"Дата в таблиці","Дата в таблиці; повтор URL")';
    if (L.first && L.counted && L.skey) {
      f.first = '=IF(' + c('counted') + '<>1,0,IF(COUNTIFS($' + L.year + '$' + first + ':$' + L.year + row + ',' + c('year') +
        ',$' + L.skey + '$' + first + ':$' + L.skey + row + ',' + c('skey') + ',$' + L.counted + '$' + first + ':$' + L.counted + row + ',1)=1,1,0))';
    }
    Object.keys(f).forEach(function (k) {
      if (r[cols[k] - 1] === '') sheet.getRange(row, cols[k]).setFormula(f[k]);
    });
    filled++;
  });

  // Нові проєкти / джерела — у списки дашборду (і коли формули в рядках стояли заздалегідь)
  if (filled) SpreadsheetApp.flush();
  syncDashboardLists_(sheet, cols);
  return filled;
}

/** Дописує нові проєкти та джерела в списки на інших аркушах (рядок копіюється разом із формулами). */
function syncDashboardLists_(sheet, cols) {
  var last = sheet.getLastRow();
  var data = sheet.getRange(cols.headerRow + 1, 1, last - cols.headerRow, sheet.getLastColumn()).getValues();
  var counted = function (r) { return Number(r[cols.counted - 1]) === 1; };
  var distinct = function (col) {
    var seen = {}, out = [];
    if (!col) return out;
    data.forEach(function (r) {
      var v = String(r[col - 1]).trim();
      if (v && counted(r) && !seen[v.toLowerCase()]) { seen[v.toLowerCase()] = true; out.push(v); }
    });
    return out;
  };
  var projects = distinct(cols.pgroup);
  var sources = distinct(cols.skey);
  sheet.getParent().getSheets().forEach(function (sh) {
    if (sh.getName() === sheet.getName() || sh.getName() === DASH.LISTS_SHEET) return;
    appendToList_(sh, /^проєкт$/, projects);
    appendToList_(sh, /^джерело \(домен/, sources);
  });
}

/** Знаходить заголовок списку і дописує відсутні назви під останнім рядком списку. */
function appendToList_(sh, headerRe, names) {
  if (!names.length || !sh.getLastRow() || !sh.getLastColumn()) return;
  var values = sh.getRange(1, 1, sh.getLastRow(), sh.getLastColumn()).getValues();
  for (var r = 0; r < values.length; r++) {
    for (var c = 0; c < values[r].length; c++) {
      if (!headerRe.test(String(values[r][c]).trim().toLowerCase())) continue;
      var end = r + 1;
      var known = {};
      while (end < values.length && String(values[end][c]).trim() !== '') {
        known[String(values[end][c]).trim().toLowerCase()] = true;
        end++;
      }
      if (end === r + 1) return; // порожній список — не наш формат
      var missing = names.filter(function (n) { return !known[n.toLowerCase()]; });
      var width = 0;
      while (c + width < values[end - 1].length && values[end - 1][c + width] !== '') width++;
      missing.forEach(function (name, k) {
        var lastRow = end + k; // 1-based номер останнього рядка списку
        sh.insertRowAfter(lastRow);
        sh.getRange(lastRow, c + 1, 1, width).copyTo(sh.getRange(lastRow + 1, c + 1, 1, width));
        sh.getRange(lastRow + 1, c + 1).setValue(name);
      });
      return;
    }
  }
}

/**
 * У колонці URL має бути сама адреса: формули ключів і дублів бачать лише текст клітинки.
 * Лінк під текстом («Посилання») або =HYPERLINK замінює на адресу, прибирає хвости utm_*.
 */
function cleanUrlCells_(sheet, first, count, col) {
  var range = sheet.getRange(first, col, count, 1);
  var values = range.getValues();
  var formulas = range.getFormulas ? range.getFormulas() : null;
  var rich = null;
  values.forEach(function (v, i) {
    var text = String(v[0]).trim();
    var url = /^https?:\/\//i.test(text) ? text : '';
    if (!url && text !== '') {
      var m = formulas && formulas[i][0].match(/^=HYPERLINK\(\s*"([^"]+)"/i);
      if (m) url = m[1];
      else {
        rich = rich || (range.getRichTextValues ? range.getRichTextValues() : []);
        var link = rich[i] && rich[i][0] && rich[i][0].getLinkUrl();
        if (link && /^https?:\/\//i.test(link)) url = link;
      }
    }
    if (!url) return;
    var clean = stripTracking_(url);
    // Звичайні адреси без міток не чіпаємо
    if (clean !== text && (url !== text || /[?&](utm_[a-z]+|fbclid|gclid)=/i.test(url))) {
      sheet.getRange(first + i, col).setValue(clean);
    }
  });
}

function stripTracking_(url) {
  var parts = url.split('#')[0].split('?');
  if (parts.length < 2) return parts[0];
  var query = parts[1].split('&').filter(function (p) { return p && !/^(utm_[a-z]+|fbclid|gclid)=/i.test(p); });
  return parts[0] + (query.length ? '?' + query.join('&') : '');
}
