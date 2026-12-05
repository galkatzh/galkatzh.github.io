/*
 * A small, forgiving BibTeX reader.
 *
 * BibTeX.parse(text) -> { entries, problems }
 *   entries:  [{ type, key, line, fields: { name: value }, raw: [{ name, source }] }]
 *   problems: [{ line, message }]
 *
 * An entry that cannot be read is skipped and reported, so one typo hides one
 * paper instead of breaking the page. Works in the browser (window.BibTeX) and
 * in Node (require), where .github/check-bib.js uses it.
 */
(function (root) {
  'use strict';

  var MONTHS = {
    jan: '1', feb: '2', mar: '3', apr: '4', may: '5', jun: '6',
    jul: '7', aug: '8', sep: '9', oct: '10', nov: '11', dec: '12'
  };

  function ParseError(message, pos) {
    this.message = message;
    this.pos = pos;
  }

  function parse(text) {
    text = String(text).replace(/\r\n?/g, '\n');
    var entries = [];
    var problems = [];
    var macros = Object.create(null);
    var seenKeys = Object.create(null);
    var pos = 0;

    function lineOf(p) {
      var line = 1;
      for (var k = 0; k < p && k < text.length; k++) if (text.charCodeAt(k) === 10) line++;
      return line;
    }

    function skipSpace() {
      while (pos < text.length) {
        var c = text[pos];
        if (c === ' ' || c === '\t' || c === '\n') { pos++; continue; }
        // A % starts a comment that runs to the end of the line.
        if (c === '%') { while (pos < text.length && text[pos] !== '\n') pos++; continue; }
        break;
      }
    }

    // Reads {...} starting at an opening brace; returns the inside.
    function readBraced() {
      var start = pos;
      var depth = 0;
      for (; pos < text.length; pos++) {
        var c = text[pos];
        if (c === '\\') { pos++; continue; }
        if (c === '{') depth++;
        else if (c === '}') {
          depth--;
          if (depth === 0) { pos++; return text.slice(start + 1, pos - 1); }
        }
      }
      throw new ParseError('a "{" is never closed', start);
    }

    // Reads "..." (braces inside may contain quotes); returns the inside.
    function readQuoted() {
      var start = pos;
      var depth = 0;
      for (pos++; pos < text.length; pos++) {
        var c = text[pos];
        if (c === '\\') { pos++; continue; }
        if (c === '{') depth++;
        else if (c === '}') depth--;
        else if (c === '"' && depth === 0) { pos++; return text.slice(start + 1, pos - 1); }
      }
      throw new ParseError('a quote (") is never closed', start);
    }

    function readName() {
      var m = /^[^\s=,{}()"#%]+/.exec(text.slice(pos, pos + 200));
      if (!m) return '';
      pos += m[0].length;
      return m[0];
    }

    // value = part ( # part )*, where part is {..}, "..", a number or a macro name.
    function readValue(fieldName) {
      var parts = [];
      var start = pos;
      for (;;) {
        skipSpace();
        var c = text[pos];
        if (c === '{') parts.push(readBraced());
        else if (c === '"') parts.push(readQuoted());
        else if (/[0-9]/.test(c || '')) parts.push(readName());
        else if (/[A-Za-z_]/.test(c || '')) {
          var macro = readName();
          var low = macro.toLowerCase();
          if (low in macros) parts.push(macros[low]);
          else if (low in MONTHS) parts.push(MONTHS[low]);
          else parts.push(macro);
        } else {
          throw new ParseError('the value of "' + fieldName + '" is missing', pos);
        }
        var end = pos;
        skipSpace();
        if (text[pos] === '#') { pos++; continue; }
        return { value: parts.join(''), source: text.slice(start, end).trim() };
      }
    }

    function readFields(close, into, raw) {
      for (;;) {
        skipSpace();
        while (text[pos] === ',') { pos++; skipSpace(); }
        if (text[pos] === close) { pos++; return; }
        if (pos >= text.length) throw new ParseError('the entry is never closed (missing "' + close + '")', pos);
        var namePos = pos;
        var name = readName();
        if (!name) throw new ParseError('unexpected "' + text[pos] + '"', pos);
        skipSpace();
        if (text[pos] !== '=') {
          throw new ParseError('"' + name + '" is not followed by "=" (is a field name or a comma missing?)', namePos);
        }
        pos++;
        var v = readValue(name);
        into[name.toLowerCase()] = v.value;
        if (raw) raw.push({ name: name, source: v.source });
        skipSpace();
        if (text[pos] === '@') {
          throw new ParseError('the entry is not closed with "' + close + '" before the next one starts', pos);
        }
        if (text[pos] !== ',' && text[pos] !== close) {
          throw new ParseError('expected "," or "' + close + '" after the value of "' + name + '"', pos);
        }
      }
    }

    // Jumps to the next "@" that starts a line, to recover after an error.
    function recover(from) {
      var re = /\n[ \t]*@/g;
      re.lastIndex = from;
      var m = re.exec(text);
      pos = m ? m.index + 1 : text.length;
    }

    while (pos < text.length) {
      var at = text.indexOf('@', pos);
      if (at < 0) break;
      var lineStart = text.lastIndexOf('\n', at) + 1;
      if (text.slice(lineStart, at).indexOf('%') >= 0) { pos = at + 1; continue; }

      var head = /^@[ \t]*([A-Za-z]+)\s*([{(])/.exec(text.slice(at, at + 100));
      if (!head) { pos = at + 1; continue; }

      var type = head[1].toLowerCase();
      var key = '';
      var close = head[2] === '{' ? '}' : ')';
      var entryLine = lineOf(at);
      pos = at + head[0].length;

      try {
        if (type === 'comment' || type === 'preamble') {
          pos = at + head[0].length - 1;
          if (close === '}') readBraced(); else recover(pos);
          continue;
        }
        if (type === 'string') {
          readFields(close, macros, null);
          for (var k in macros) {
            if (k !== k.toLowerCase()) { macros[k.toLowerCase()] = macros[k]; delete macros[k]; }
          }
          continue;
        }

        skipSpace();
        var keyStart = pos;
        while (pos < text.length && text[pos] !== ',' && text[pos] !== close && text[pos] !== '\n') pos++;
        key = text.slice(keyStart, pos).trim();
        if (/[=\s]/.test(key)) throw new ParseError('the citation key "' + key + '" looks wrong (is it missing?)', keyStart);

        var fields = {};
        var raw = [];
        readFields(close, fields, raw);

        if (key && seenKeys[key]) {
          problems.push({
            line: entryLine,
            message: 'duplicate citation key "' + key + '" (also used on line ' + seenKeys[key] + ')'
          });
        }
        if (key) seenKeys[key] = entryLine;
        entries.push({ type: type, key: key, line: entryLine, fields: fields, raw: raw });
      } catch (err) {
        if (!(err instanceof ParseError)) throw err;
        var label = '@' + type + (key ? '{' + key + '}' : '');
        problems.push({
          line: lineOf(err.pos),
          message: label + ' (line ' + entryLine + ') was skipped: ' + err.message
        });
        // Resume at the line where the problem was found: if a closing brace
        // was forgotten, the next entry may start right there.
        recover(Math.max(at + 1, text.lastIndexOf('\n', err.pos - 1)));
      }
    }

    return { entries: entries, problems: problems };
  }

  var api = { parse: parse };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.BibTeX = api;
})(this);
