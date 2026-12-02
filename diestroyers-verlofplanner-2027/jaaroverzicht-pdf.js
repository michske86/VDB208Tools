const year = 2027;
const page = { width: 1400, height: 990, left: 42, right: 1358 };
const weekdays = ['MA', 'DI', 'WO', 'DO', 'VR', 'ZA', 'ZO'];
const monthFormat = new Intl.DateTimeFormat('nl-BE', { month: 'long', timeZone: 'UTC' });
const nameOrder = new Intl.Collator('nl-BE');
const limits = [
  { ink: '#b52f44', paper: '#fcebef', label: '0' },
  { ink: '#8b6206', paper: '#fff4d9', label: '1' },
  { ink: '#247050', paper: '#eaf5ee', label: '2+' }
];
const teamColors = [
  '#2456bb', '#087c71', '#7250a8', '#b42d70', '#ae5c11', '#37445f',
  '#00799e', '#8a3242', '#546c22', '#9c3d12', '#4542a2', '#89633a'
];
const plus = [
  [-0.31, -1], [0.31, -1], [0.31, -0.31], [1, -0.31],
  [1, 0.31], [0.31, 0.31], [0.31, 1], [-0.31, 1],
  [-0.31, 0.31], [-1, 0.31], [-1, -0.31], [-0.31, -0.31]
];
const cross = plus.map(([x, y]) => [(x - y) * 0.76, (x + y) * 0.76]);
const star = Array.from({ length: 10 }, (_, index) => {
  const angle = index * Math.PI / 5 - Math.PI / 2;
  const radius = index % 2 ? 0.48 : 1;
  return [Math.cos(angle) * radius, Math.sin(angle) * radius];
});
const teamShapes = [
  'circle',
  [[-0.8, -0.8], [0.8, -0.8], [0.8, 0.8], [-0.8, 0.8]],
  [[0, -1], [1, 0], [0, 1], [-1, 0]],
  [[0, -1], [1, 0.85], [-1, 0.85]],
  plus,
  'ring',
  star,
  cross,
  [[-1, -0.85], [1, -0.85], [0, 1]],
  [[-1, 0], [-0.5, -0.87], [0.5, -0.87], [1, 0], [0.5, 0.87], [-0.5, 0.87]],
  [[-1, -0.4], [1, -0.4], [1, 0.4], [-1, 0.4]],
  [[-0.4, -1], [0.4, -1], [0.4, 1], [-0.4, 1]]
];
const ink = '#222328';
const muted = '#565962';
const lineColor = '#dcdfe4';
const pad = number => String(number).padStart(2, '0');
const isoDate = (month, day) => `${year}-${pad(month)}-${pad(day)}`;

function exportData({ employees = [], requests = [], holidays = [], periods = [] }) {
  const team = [...employees].sort((a, b) => a.id - b.id).map((person, index) => ({
    ...person,
    color: teamColors[index] ?? `hsl(${index * 137.508 % 360} 58% 34%)`,
    shape: teamShapes[index % teamShapes.length]
  }));
  const peopleById = new Map(team.map(person => [String(person.id), person]));
  const byDay = new Map();
  for (const request of requests) {
    if (request.status && request.status !== 'pending' && request.status !== 'approved') continue;
    const person = peopleById.get(String(request.employee_id));
    if (!person) continue;
    if (!byDay.has(request.date)) byDay.set(request.date, []);
    byDay.get(request.date).push(person);
  }
  for (const people of byDay.values()) people.sort((a, b) => a.id - b.id);
  const events = [
    ...holidays.map(({ date, title }) => ({ start: date, end: date, title })),
    ...periods.map(({ start_date, end_date, title, kind }) => ({
      start: start_date,
      end: end_date,
      title: kind === 'Zondagsopening' && /^open$/i.test(title.trim()) ? kind : title
    }))
  ];
  const months = Array.from({ length: 12 }, (_, index) => {
    const number = index + 1;
    const start = new Date(Date.UTC(year, index, 1));
    const monthName = monthFormat.format(start);
    const dayCount = new Date(Date.UTC(year, number, 0)).getUTCDate();
    const first = isoDate(number, 1);
    const last = isoDate(number, dayCount);
    const notes = events.filter(event => event.start <= last && event.end >= first)
      .map(event => ({
        start: (event.start < first ? first : event.start).slice(-2),
        end: (event.end > last ? last : event.end).slice(-2),
        title: event.title
      }))
      .sort((a, b) => a.start.localeCompare(b.start) || a.end.localeCompare(b.end) || nameOrder.compare(a.title, b.title));
    return {
      name: monthName[0].toLocaleUpperCase('nl-BE') + monthName.slice(1),
      number, dayCount, offset: (start.getUTCDay() + 6) % 7, notes
    };
  });
  return { team: team.sort((a, b) => nameOrder.compare(a.name, b.name)), byDay, months };
}

function wrapText(context, value, width) {
  const lines = [];
  let current = '';
  for (const word of value.trim().split(/\s+/)) {
    const candidate = current ? `${current} ${word}` : word;
    if (context.measureText(candidate).width <= width) {
      current = candidate;
      continue;
    }
    if (current) lines.push(current);
    current = '';
    for (const character of word) {
      if (current && context.measureText(current + character).width > width) {
        lines.push(current);
        current = '';
      }
      current += character;
    }
  }
  if (current) lines.push(current);
  return lines;
}

function drawCalendar(canvas, data, maximumForDay) {
  const context = canvas.getContext('2d', { alpha: false });
  context.scale(canvas.width / page.width, canvas.height / page.height);
  const { left, right, width, height } = page;
  const font = (size, bold = false) => `${bold ? '700' : '400'} ${size}px Arial, sans-serif`;
  function text(value, x, y, { size = 14, color = ink, bold = false, align = 'left' } = {}) {
    context.font = font(size, bold);
    context.fillStyle = color;
    context.textAlign = align;
    context.textBaseline = 'middle';
    context.fillText(value, x, y);
  }
  function rectangle(x, y, w, h, color, radius = 0) {
    context.fillStyle = color;
    if (!radius) {
      context.fillRect(x, y, w, h);
      return;
    }
    context.beginPath();
    context.roundRect(x, y, w, h, radius);
    context.fill();
  }
  function teamIcon(x, y, radius, { color, shape }) {
    context.beginPath();
    if (shape === 'ring') {
      context.strokeStyle = color;
      context.lineWidth = radius * 0.53;
      context.arc(x, y, radius * 0.73, 0, Math.PI * 2);
      context.stroke();
      return;
    }
    if (shape === 'circle') {
      context.arc(x, y, radius * 0.88, 0, Math.PI * 2);
    } else {
      const [[firstX, firstY], ...rest] = shape;
      context.moveTo(x + firstX * radius, y + firstY * radius);
      for (const [dx, dy] of rest) context.lineTo(x + dx * radius, y + dy * radius);
      context.closePath();
    }
    context.fillStyle = color;
    context.fill();
  }

  const headerTop = 196;
  const headerHeight = 28;
  const gridTop = headerTop + headerHeight;
  const daysLeft = left + 106;
  const notesLeft = right - 271;
  const columnCount = Math.max(...data.months.map(month => month.offset + month.dayCount));
  const dayWidth = (notesLeft - daysLeft) / columnCount;
  const nameLeft = notesLeft + 57;
  const noteWidth = right - nameLeft - 11;
  const legendLabelWidth = 147;
  const footerTop = 939;

  const peoplePerRow = Math.ceil(data.team.length / 2);
  const legendLeft = left + legendLabelWidth;
  const legendColumnWidth = (right - legendLeft) / Math.max(1, peoplePerRow);
  const legendTextWidth = legendColumnWidth - 28;
  const legendRows = [data.team.slice(0, peoplePerRow), data.team.slice(peoplePerRow)]
    .map(people => people.map(person => {
      context.font = font(13, true);
      const nameLines = wrapText(context, person.name, legendTextWidth);
      const requested = (person.charged ?? 0) + (person.pending ?? 0);
      const budget = `(${requested} van ${person.allowance} dagen aangevraagd)`;
      context.font = font(11);
      const budgetLines = wrapText(context, budget, legendTextWidth);
      return { person, nameLines, budgetLines };
    }));
  const legendRowHeights = legendRows.map(row => Math.max(30, ...row.map(
    ({ nameLines, budgetLines }) => nameLines.length * 15 + budgetLines.length * 13 + 5
  )));
  const legendHeight = legendRowHeights[0] + legendRowHeights[1];
  const gridBottom = Math.min(829, footerTop - legendHeight - 63);
  const gridHeight = gridBottom - gridTop;
  let layout;
  for (const size of [11, 10, 9, 8, 7]) {
    context.font = font(size);
    const spacing = size + 1.2;
    const notes = data.months.map(month => month.notes.flatMap(note =>
      wrapText(context, note.title, noteWidth).map((title, index) => ({
        title,
        date: index ? '' : note.start === note.end ? note.start : `${note.start}-${note.end}`
      }))
    ));
    const minimums = notes.map(month => Math.max(37, month.length * spacing + 4));
    const total = minimums.reduce((sum, minimum) => sum + minimum, 0);
    if (total <= gridHeight) {
      let available = gridHeight;
      let regularRows = 12;
      for (const minimum of [...minimums].sort((a, b) => b - a)) {
        if (minimum <= available / regularRows) break;
        available -= minimum;
        regularRows -= 1;
      }
      const regularHeight = regularRows ? available / regularRows : 0;
      layout = { size, spacing, notes, heights: minimums.map(minimum => Math.max(minimum, regularHeight)) };
      break;
    }
  }
  if (!layout) throw Error('Er zijn te veel speciale momenten om leesbaar op één A4 te passen.');

  rectangle(0, 0, width, height, '#ffffff');
  rectangle(left, 40, 44, 4, '#b93049');
  text('THE DIESTROYERS  /  VERLOFPLANNER', left, 67, { size: 15, bold: true, color: '#b93049' });
  text('Verlofplanning per dag', left, 113, { size: 46, bold: true });
  text('Verlofaanvragen en speciale momenten per maand.', left, 154, { size: 17, color: muted });
  text(year, right, 100, { size: 56, bold: true, align: 'right' });
  text('JANUARI - DECEMBER', right, 151, { size: 14, bold: true, color: muted, align: 'right' });
  rectangle(left, 180, right - left, 1, lineColor);

  rectangle(left, headerTop, right - left, headerHeight, '#2c303a', 5);
  const headerY = headerTop + headerHeight / 2;
  const headerStyle = { size: 11, bold: true, color: '#ffffff' };
  text('MAAND', left + 11, headerY, headerStyle);
  text('SPECIALE MOMENTEN', notesLeft + 11, headerY, headerStyle);
  for (let column = 0; column < columnCount; column += 1) {
    const x = daysLeft + column * dayWidth;
    if (column % 7 === 0) rectangle(x, headerTop + 3, 1, headerHeight - 6, '#626773');
    text(weekdays[column % 7], x + dayWidth / 2, headerY,
      { ...headerStyle, size: 9, color: column % 7 < 5 ? '#ffffff' : '#c6cad1', align: 'center' });
  }
  rectangle(notesLeft, headerTop + 3, 1, headerHeight - 6, '#626773');

  let top = gridTop;
  for (const [index, month] of data.months.entries()) {
    const rowHeight = layout.heights[index];
    rectangle(left, top, daysLeft - left, rowHeight, index % 2 ? '#f7f7f9' : '#f1f2f5');
    text(month.name, left + 10, top + rowHeight / 2, { size: 14, bold: true });
    for (let column = 0; column < columnCount; column += 1) {
      const x = daysLeft + column * dayWidth;
      const day = column - month.offset + 1;
      if (day < 1 || day > month.dayCount) {
        rectangle(x, top, dayWidth, rowHeight, '#edf0f3');
        continue;
      }
      if (column % 7 >= 5) rectangle(x, top, dayWidth, rowHeight, '#f5f6f8');
      const date = isoDate(month.number, day);
      const maximum = maximumForDay(date);
      const palette = limits[Math.min(maximum, 2)];
      const people = data.byDay.get(date) ?? [];
      const exceeded = people.length > maximum;
      const center = x + dayWidth / 2;
      if (exceeded) rectangle(center - 10, top + 3, 20, 20, palette.paper, 4);
      text(day, center, top + 13, { size: 16, color: palette.ink, bold: exceeded, align: 'center' });

      const across = Math.min(3, people.length);
      const dotRows = Math.ceil(people.length / 3);
      const spacing = Math.min(8.5, (rowHeight - 27) / Math.max(dotRows, 1));
      for (const [i, person] of people.entries()) {
        const row = Math.floor(i / 3);
        const rowSize = Math.min(across, people.length - row * 3);
        teamIcon(center + (i % 3 - (rowSize - 1) / 2) * 8.1,
          top + 27 + (row + 0.5) * spacing, Math.min(3.55, spacing * 0.43), person);
      }
    }
    if (index % 2 === 0) rectangle(notesLeft, top, right - notesLeft, rowHeight, '#fafafb');
    const notes = layout.notes[index];
    for (const [i, note] of notes.entries()) {
      const y = top + rowHeight / 2 + (i - (notes.length - 1) / 2) * layout.spacing;
      text(note.date, notesLeft + 11, y, { size: layout.size, color: muted, bold: true });
      text(note.title, nameLeft, y, { size: layout.size });
    }
    rectangle(left, top, right - left, 0.7, lineColor);
    top += rowHeight;
  }
  for (let column = 0; column <= columnCount; column += 1) {
    const weekly = column % 7 === 0 || column === columnCount;
    rectangle(daysLeft + column * dayWidth, gridTop, weekly ? 1 : 0.55, gridHeight,
      weekly ? '#c7cbd3' : '#e4e6eb');
  }
  rectangle(left, gridBottom, right - left, 1, '#c7cbd3');

  const legendTop = gridBottom + 13;
  text('TEAMLEDEN', left, legendTop + 9, { size: 12, color: muted, bold: true });
  legendRows.forEach((row, rowIndex) => {
    const nameY = legendTop + 9 + (rowIndex ? legendRowHeights[0] : 0);
    row.forEach(({ person, nameLines, budgetLines }, column) => {
      const x = legendLeft + column * legendColumnWidth;
      teamIcon(x + 6, nameY, 6, person);
      nameLines.forEach((label, index) => {
        text(label, x + 18, nameY + index * 15, { size: 13, bold: true });
      });
      budgetLines.forEach((label, index) => {
        text(label, x + 18, nameY + nameLines.length * 15 + index * 13, { size: 11, color: muted });
      });
    });
  });
  const keyY = legendTop + legendHeight + 16;
  rectangle(left, keyY - 19, right - left, 1, lineColor);
  text('AANGERADEN MAXIMUM', left, keyY, { size: 12, color: muted, bold: true });
  for (const [index, limit] of limits.entries()) {
    const x = left + 173 + index * 45;
    rectangle(x, keyY - 11, 30, 22, limit.paper, 4);
    text(limit.label, x + 15, keyY, { size: 15, color: limit.ink, bold: true, align: 'center' });
  }
  text('Vet dagnummer = maximum overschreden', left + 325, keyY, { size: 13, bold: true });
  rectangle(left, footerTop, right - left, 1, lineColor);
  text('Goedgekeurde aanvragen en aanvragen in behandeling.', left, footerTop + 16, { size: 12, color: muted });
  const exportedOn = new Intl.DateTimeFormat('nl-BE', { dateStyle: 'long', timeZone: 'Europe/Brussels' }).format();
  text(`Geëxporteerd op ${exportedOn}`, right, footerTop + 16, { size: 12, color: muted, align: 'right' });
}

function landscapePdf(image, width, height) {
  // Embed the 300 dpi calendar as one image on an exact A4 landscape page.
  const encoder = new TextEncoder();
  const pageWidth = (297 * 72 / 25.4).toFixed(6);
  const pageHeight = (210 * 72 / 25.4).toFixed(6);
  const chunks = [];
  const offsets = [0];
  let length = 0;
  function append(value) {
    const bytes = typeof value === 'string' ? encoder.encode(value) : value;
    chunks.push(bytes);
    length += bytes.byteLength;
  }
  function object(id, content, stream) {
    offsets[id] = length;
    append(`${id} 0 obj\n${content}\n`);
    if (stream) {
      append('stream\n');
      append(stream);
      append('\nendstream\n');
    }
    append('endobj\n');
  }
  append('%PDF-1.4\n');
  object(1, '<< /Type /Catalog /Pages 2 0 R >>');
  object(2, '<< /Type /Pages /Count 1 /Kids [3 0 R] >>');
  object(3, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pageWidth} ${pageHeight}] /Resources << /XObject << /Calendar 4 0 R >> >> /Contents 5 0 R >>`);
  object(4, `<< /Type /XObject /Subtype /Image /Width ${width} /Height ${height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${image.byteLength} >>`, image);
  const commands = encoder.encode(`q\n${pageWidth} 0 0 ${pageHeight} 0 0 cm\n/Calendar Do\nQ\n`);
  object(5, `<< /Length ${commands.length} >>`, commands);
  const xref = length;
  append(`xref\n0 ${offsets.length}\n0000000000 65535 f \n`);
  for (const offset of offsets.slice(1)) append(`${String(offset).padStart(10, '0')} 00000 n \n`);
  append(`trailer\n<< /Size ${offsets.length} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
  return new Blob(chunks, { type: 'application/pdf' });
}

export async function makeYearPdf(snapshot, maximumForDay) {
  const canvas = document.createElement('canvas');
  canvas.width = 3508;
  canvas.height = 2480;
  try {
    drawCalendar(canvas, exportData(snapshot), maximumForDay);
    const jpeg = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', 0.97));
    if (!jpeg) throw Error('Het jaaroverzicht kon niet worden omgezet naar PDF.');
    return landscapePdf(await jpeg.arrayBuffer(), canvas.width, canvas.height);
  } finally {
    canvas.width = canvas.height = 1;
  }
}
