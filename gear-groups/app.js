'use strict';

(function () {
  const G = window.GearGroup;
  let pieces = null;
  let fileLabel = '';

  const fileInput = document.querySelector('#file');
  const dropzone = document.querySelector('#dropzone');
  const fileName = document.querySelector('#file-name');
  const clearButton = document.querySelector('#clear-file');
  const ignoreList = document.querySelector('#ignore-list');
  const mustList = document.querySelector('#must-list');
  const setList = document.querySelector('#set-list');
  const slotList = document.querySelector('#slot-list');
  const sortList = document.querySelector('#sort-list');
  const results = document.querySelector('#results');
  const summary = document.querySelector('#summary');
  let selectedSets = new Set();
  let selectedSlots = new Set();
  let seenSlots = new Set();

  function el(tag, attrs, children) {
    const node = document.createElement(tag);
    const props = attrs || {};
    Object.keys(props).forEach(function (key) {
      const value = props[key];
      if (value == null || value === false) return;
      if (key === 'class') node.className = value;
      else if (key === 'dataset') {
        Object.keys(value).forEach(function (name) {
          node.dataset[name] = value[name];
        });
      } else node.setAttribute(key, String(value));
    });
    const list = [].concat(children || []);
    list.forEach(function (child) {
      if (child == null || child === false) return;
      node.append(child.nodeType ? child : document.createTextNode(String(child)));
    });
    return node;
  }

  function paintChoices() {
    G.STAT_ORDER.forEach(function (type) {
      ignoreList.append(choice('ignore', type));
      mustList.append(choice('must', type));
    });
    paintSort(G.STAT_ORDER.slice());
  }

  function choice(name, type) {
    const input = el('input', { type: 'checkbox', name: name, value: type });
    input.addEventListener('change', function () {
      if (input.checked) {
        const otherName = name === 'ignore' ? 'must' : 'ignore';
        const other = document.querySelector('input[name="' + otherName + '"][value="' + type + '"]');
        if (other) other.checked = false;
      }
      render();
    });
    return el('label', { class: 'check' }, [input, G.statLabel(type)]);
  }

  function paintSort(order) {
    sortList.replaceChildren();
    order.forEach(function (type, index) {
      const up = el('button', { type: 'button', 'data-dir': '-1' }, '上移');
      const down = el('button', { type: 'button', 'data-dir': '1' }, '下移');
      if (index === 0) up.disabled = true;
      if (index === order.length - 1) down.disabled = true;
      sortList.append(el('li', { dataset: { stat: type } }, [
        el('span', { class: 'order' }, String(index + 1)),
        el('span', { class: 'sort-name' }, G.statLabel(type)),
        el('span', { class: 'sort-actions' }, [up, down]),
      ]));
    });
  }

  function currentSortOrder() {
    return Array.from(sortList.querySelectorAll('li[data-stat]')).map(function (node) {
      return node.dataset.stat;
    });
  }

  function readOptions() {
    const n = document.querySelector('input[name="n"]:checked');
    const location = document.querySelector('input[name="location"]:checked');
    return {
      n: n ? Number(n.value) : 2,
      location: location ? location.value : 'all',
      ignore: checkedValues('ignore'),
      mustInclude: checkedValues('must'),
      sortOrder: currentSortOrder(),
      sets: Array.from(selectedSets),
      slots: Array.from(selectedSlots),
    };
  }

  function gearCheck(name, item, checked, onChange) {
    const input = el('input', { type: 'checkbox', name: name, value: item.id });
    input.checked = checked;
    input.addEventListener('change', function () { onChange(input.checked); });
    return el('label', { class: 'check' }, [input, item.label]);
  }

  function resetGearFilters() {
    selectedSets = new Set();
    selectedSlots = new Set();
    seenSlots = new Set();
    setList.replaceChildren(el('p', { class: 'hint' }, '選擇檔案後，會列出這份檔案裡的套裝。'));
    slotList.replaceChildren(el('p', { class: 'hint' }, '選擇檔案後，會列出已勾選套裝裡的部位。'));
  }

  function prepareGearFilters() {
    const catalog = G.gearCatalog(pieces);
    selectedSets = new Set(catalog.sets.map(function (item) { return item.id; }));
    selectedSlots = new Set();
    seenSlots = new Set();
    paintSets();
    paintSlots();
  }

  function paintSets() {
    const catalog = G.gearCatalog(pieces);
    setList.replaceChildren();
    if (!catalog.sets.length) {
      setList.append(el('p', { class: 'hint' }, '這份檔案沒有可辨識的套裝。'));
      return;
    }
    catalog.sets.forEach(function (item) {
      setList.append(gearCheck('set', item, selectedSets.has(item.id), function (checked) {
        if (checked) selectedSets.add(item.id);
        else selectedSets.delete(item.id);
        paintSlots();
        render();
      }));
    });
  }

  function paintSlots() {
    const offered = G.gearCatalog(pieces, Array.from(selectedSets)).slots;
    offered.forEach(function (item) {
      if (seenSlots.has(item.id)) return;
      seenSlots.add(item.id);
      selectedSlots.add(item.id);
    });
    slotList.replaceChildren();
    if (!offered.length) {
      slotList.append(el('p', { class: 'hint' }, '已勾選的套裝裡沒有部位。'));
      return;
    }
    offered.forEach(function (item) {
      slotList.append(gearCheck('slot', item, selectedSlots.has(item.id), function (checked) {
        if (checked) selectedSlots.add(item.id);
        else selectedSlots.delete(item.id);
        render();
      }));
    });
  }

  function checkedValues(name) {
    return Array.from(document.querySelectorAll('input[name="' + name + '"]:checked')).map(function (node) {
      return node.value;
    });
  }

  function moveSort(type, dir) {
    const order = currentSortOrder();
    const index = order.indexOf(type);
    const next = index + dir;
    if (index < 0 || next < 0 || next >= order.length) return;
    const swapped = order[index];
    order[index] = order[next];
    order[next] = swapped;
    paintSort(order);
    render();
  }

  function readFile(file) {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = function () {
      try {
        let text = String(reader.result || '').replace(/^\uFEFF/, '');
        let data = JSON.parse(text);
        if (typeof data === 'string') data = JSON.parse(data);
        pieces = G.parseExport(data);
        fileLabel = file.name;
        fileName.textContent = file.name;
        clearButton.hidden = false;
        prepareGearFilters();
        render();
      } catch (error) {
        pieces = null;
        fileLabel = file.name;
        fileName.textContent = file.name;
        clearButton.hidden = false;
        resetGearFilters();
        summary.replaceChildren();
        results.replaceChildren(el('p', { class: 'message error', role: 'alert' }, '這份檔案不是可讀的 JSON。'));
      }
    };
    reader.readAsText(file, 'UTF-8');
  }

  function render() {
    if (!pieces) {
      summary.replaceChildren();
      results.replaceChildren(el('div', { class: 'message' }, [
        el('p', {}, '選擇 Fribbels 匯出的 JSON。角色身上與包包的裝備會一起比較。'),
        el('p', {}, '這裡只依副屬性的種類整理，不判斷數值好壞，也不建議留或賣。'),
      ]));
      return;
    }

    const result = G.groupGear(pieces, readOptions());
    paintSummary(result);
    paintResults(result);
  }

  function paintSummary(result) {
    const counts = result.counts;
    const options = readOptions();
    const range = options.location === 'hero' ? '只看角色身上' : options.location === 'bag' ? '只看包包' : '全部';
    const compareLine = options.location === 'hero'
      ? '現在只比較角色身上的裝備。'
      : options.location === 'bag'
        ? '現在只比較包包裡的裝備。'
        : '角色身上與包包會一起比較。';
    summary.replaceChildren(el('div', { class: 'summary-card' }, [
      el('p', {}, fileLabel + '：讀取 ' + counts.parsed + ' 件（角色身上 ' + counts.hero + '、包包 ' + counts.bag + '）。'),
      el('p', {}, '顯示範圍是「' + range + '」，目前列出 ' + counts.shown + ' 件，分成 ' + counts.groupCount + ' 組。檔案中已鎖定 ' + counts.locked + ' 件，只會標註，不會因為鎖定而排除。'),
      el('p', { class: 'quiet' }, compareLine + '同一件裝備可能出現在多個組。不會把不同副屬性加總，也不評分。'),
    ]));
  }

  function paintResults(result) {
    results.replaceChildren();
    if (!result.counts.shown) {
      results.append(el('p', { class: 'message' }, '這個篩選下沒有裝備。'));
      return;
    }

    if (result.groups.length) {
      results.append(renderGrouped(result.groups));
    } else {
      results.append(el('p', { class: 'message' }, '目前的條件下沒有兩件以上、副屬性種類重疊夠多的 +15 裝備。'));
    }

    if (result.underleveled.length) {
      results.append(sectionList(
        '未滿等',
        '強化不是 +15 的裝備另列在這裡，不和 +15 比較。',
        result.underleveled,
        true
      ));
    }
    if (result.ungrouped.length) {
      results.append(sectionList(
        '+15 未進入任何組',
        '這些是 +15，但以現在的 N、忽略與必須同時有，沒有組成至少兩件的組。',
        result.ungrouped,
        true
      ));
    }
    if (result.incomplete.length) {
      results.append(sectionList(
        '資料不完整',
        '缺少套裝、部位或副屬性，所以沒有分組。',
        result.incomplete,
        true
      ));
    }
  }

  function renderGrouped(groups) {
    const wrap = el('div', { class: 'grouped' });
    let setNode = null;
    let slotNode = null;
    let setKey = null;
    let slotKey = null;

    groups.forEach(function (group) {
      if (group.set !== setKey) {
        setKey = group.set;
        slotKey = null;
        setNode = el('section', { class: 'set-block', dataset: { set: group.set || '' } }, [
          el('h2', {}, group.setLabel),
        ]);
        wrap.append(setNode);
      }
      const slotId = group.set + '||' + group.slot;
      if (slotId !== slotKey) {
        slotKey = slotId;
        slotNode = el('section', { class: 'slot-block', dataset: { slot: group.slot || '' } }, [
          el('h3', {}, group.slotLabel),
        ]);
        setNode.append(slotNode);
      }
      slotNode.append(renderGroup(group));
    });
    return wrap;
  }

  function renderGroup(group) {
    const shared = new Set(group.sharedTypes);
    const heading = group.setLabel + ' · ' + group.slotLabel + ' · ' + group.sharedLabels.join('、');
    const sortText = group.sortLabels.map(function (label) { return label + ' ↓'; }).join(' → ');
    const card = el('article', {
      class: 'group' + (group.oversized ? ' oversized' : ''),
      dataset: { count: String(group.count), shared: group.sharedTypes.join('|') },
    }, [
      el('h4', {}, heading),
      el('p', { class: 'meta' }, '共同副屬性：' + group.sharedLabels.join('、')),
      el('p', { class: 'meta' }, '排序：' + (sortText || '—')),
      el('p', { class: 'count' }, '共 ' + group.count + ' 件'),
    ]);
    if (group.oversized) card.append(el('p', { class: 'note' }, group.note));
    card.append(pieceTable(group.pieces, shared, false));
    return card;
  }

  function sectionList(title, lead, list, withPlace) {
    return el('section', { class: 'extra', dataset: { section: title } }, [
      el('h2', {}, title),
      el('p', { class: 'lead' }, lead),
      el('p', { class: 'count' }, '共 ' + list.length + ' 件'),
      pieceTable(list, new Set(), withPlace),
    ]);
  }

  function pieceTable(list, shared, withPlace) {
    const head = [el('th', {}, '編號'), el('th', {}, '強化')];
    if (withPlace) {
      head.push(el('th', {}, '套裝'), el('th', {}, '部位'));
    }
    head.push(el('th', {}, '主屬性'), el('th', {}, '副屬性'), el('th', {}, '標註'));
    const body = el('tbody');
    list.forEach(function (piece) {
      body.append(pieceRow(piece, shared, withPlace));
    });
    return el('div', { class: 'table-wrap' }, [
      el('table', {}, [el('thead', {}, [el('tr', {}, head)]), body]),
    ]);
  }

  function pieceRow(piece, shared, withPlace) {
    const cells = [
      el('td', { class: 'id' }, piece.displayId),
      el('td', { class: 'num' }, piece.enhance == null ? '—' : '+' + G.formatNumber(piece.enhance)),
    ];
    if (withPlace) {
      cells.push(el('td', { class: 'place' }, piece.setLabel), el('td', { class: 'place' }, piece.slotLabel));
    }
    cells.push(
      el('td', { class: 'main' }, formatMain(piece)),
      el('td', {}, substatList(piece, shared)),
      el('td', {}, annotations(piece))
    );
    return el('tr', {
      dataset: {
        id: piece.id || '',
        location: piece.location,
        locked: piece.locked ? 'true' : 'false',
      },
    }, cells);
  }

  function formatMain(piece) {
    if (!piece.main) return '—';
    const label = piece.main.label || '—';
    const value = G.formatNumber(piece.main.value);
    if (label === '—' && value === '—') return '—';
    return label + ' ' + value;
  }

  function substatList(piece, shared) {
    const wrap = el('div', { class: 'subs' });
    piece.substats.forEach(function (sub) {
      const text = sub.label + ' ' + G.formatNumber(sub.value);
      wrap.append(el('span', { class: shared.has(sub.type) ? 'sub shared' : 'sub' }, text));
    });
    piece.unknownSubstats.forEach(function (sub) {
      wrap.append(el('span', { class: 'sub unknown' }, (sub.rawType || '未辨識') + ' ' + G.formatNumber(sub.value)));
    });
    if (!wrap.childNodes.length) wrap.append(document.createTextNode('—'));
    return wrap;
  }

  function annotations(piece) {
    const wrap = el('div', { class: 'tags' });
    const where = piece.location === 'hero'
      ? (piece.heroName ? piece.locationLabel + ' · ' + piece.heroName : piece.locationLabel)
      : piece.locationLabel;
    wrap.append(el('span', { class: piece.location === 'hero' ? 'tag hero' : 'tag bag' }, where));
    if (piece.locked) wrap.append(el('span', { class: 'tag lock' }, '已鎖定'));
    if (piece.issues && piece.issues.length) {
      wrap.append(el('span', { class: 'tag issue' }, piece.issues.join('、')));
    }
    return wrap;
  }

  paintChoices();

  fileInput.addEventListener('change', function () {
    const file = fileInput.files && fileInput.files[0];
    if (file) readFile(file);
  });

  clearButton.addEventListener('click', function () {
    pieces = null;
    fileLabel = '';
    fileName.textContent = '';
    fileInput.value = '';
    clearButton.hidden = true;
    resetGearFilters();
    render();
  });

  ['dragenter', 'dragover'].forEach(function (name) {
    dropzone.addEventListener(name, function (event) {
      event.preventDefault();
      dropzone.classList.add('drag');
    });
  });
  ['dragleave', 'drop'].forEach(function (name) {
    dropzone.addEventListener(name, function (event) {
      event.preventDefault();
      dropzone.classList.remove('drag');
    });
  });
  dropzone.addEventListener('drop', function (event) {
    const file = event.dataTransfer && event.dataTransfer.files && event.dataTransfer.files[0];
    if (file) readFile(file);
  });

  document.querySelectorAll('input[name="n"], input[name="location"]').forEach(function (input) {
    input.addEventListener('change', render);
  });

  sortList.addEventListener('click', function (event) {
    const button = event.target.closest('button');
    if (!button || button.disabled) return;
    const row = button.closest('li');
    if (!row) return;
    moveSort(row.dataset.stat, Number(button.dataset.dir));
  });

  render();
})();
