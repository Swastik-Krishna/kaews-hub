import qrcode from './vendor/qrcode-generator.cjs';

// Version 1-L byte-mode QR. The only payload is an 11-character ASCII ticket.
export function ticketQr(ticket) {
  const size = 21;
  const grid = Array.from({length: size}, () => Array(size).fill(null));
  const put = (x, y, value) => {
    if (x >= 0 && y >= 0 && x < size && y < size) grid[y][x] = Number(value);
  };
  for (const [cx, cy] of [[3, 3], [17, 3], [3, 17]]) {
    for (let y = -4; y <= 4; y++) for (let x = -4; x <= 4; x++) {
      const edge = Math.max(Math.abs(x), Math.abs(y));
      put(cx + x, cy + y, edge !== 2 && edge !== 4);
    }
  }
  for (let i = 8; i < 13; i++) {
    put(6, i, i % 2 === 0);
    put(i, 6, i % 2 === 0);
  }
  // BCH-encoded format value for level L and mask 0.
  const format = 0x77c4;
  const flag = (i) => (format >> i) & 1;
  for (let i = 0; i < 6; i++) put(8, i, flag(i));
  put(8, 7, flag(6));
  put(8, 8, flag(7));
  put(7, 8, flag(8));
  for (let i = 9; i < 15; i++) put(14 - i, 8, flag(i));
  for (let i = 0; i < 8; i++) put(20 - i, 8, flag(i));
  for (let i = 8; i < 15; i++) put(8, i + 6, flag(i));
  put(8, 13, 1);

  const bits = [0, 1, 0, 0];
  const byte = (n) => Array.from({length: 8}, (_, i) => (n >> (7 - i)) & 1);
  bits.push(...byte(ticket.length));
  for (const c of ticket) bits.push(...byte(c.charCodeAt(0)));
  bits.push(0, 0, 0, 0);
  const words = [];
  for (let i = 0; i < bits.length; i += 8) {
    words.push(bits.slice(i, i + 8).reduce((n, bit) => n * 2 + bit, 0));
  }
  for (let i = 0; words.length < 19; i++) words.push(i % 2 ? 17 : 236);
  const ecc = Array(7).fill(0);
  const generator = [127, 122, 154, 164, 11, 68, 117];
  for (const word of words) {
    const factor = word ^ ecc.shift();
    ecc.push(0);
    generator.forEach((coefficient, i) => { ecc[i] ^= multiply(factor, coefficient); });
  }
  const data = words.concat(ecc).flatMap(byte);
  let index = 0;
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right--;
    const upward = ((right + 1) & 2) === 0;
    for (let row = 0; row < size; row++) {
      const y = upward ? size - 1 - row : row;
      for (const x of [right, right - 1]) {
        if (grid[y][x] === null) put(x, y, data[index++] ^ Number((x + y) % 2 === 0));
      }
    }
  }
  const path = grid.flatMap((row, y) => row.map((dark, x) => dark ? `M${x + 4} ${y + 4}h1v1h-1z` : '')).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 29 29" shape-rendering="crispEdges"><path fill="white" d="M0 0h29v29H0z"/><path d="${path}"/></svg>`;
}

function multiply(a, b) {
  let product = 0;
  while (b) {
    if (b & 1) product ^= a;
    a = (a << 1) ^ (a & 128 ? 0x11d : 0);
    b >>= 1;
  }
  return product;
}

export function donationQr(upiId,payee,caseId) {
  const params = [
    ['pa',upiId],['pn',payee],['tn','KAEWS rescue case '+caseId],['cu','INR']
  ].map(([key,value])=>key+'='+encodeURIComponent(value)).join('&');
  const code = qrcode(0,'M');
  code.addData('upi://pay?'+params,'Byte');
  code.make();
  return code.createSvgTag({cellSize:5,margin:20,scalable:true});
}
