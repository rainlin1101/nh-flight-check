const sessionKey = 'flight-sec-check.current';
const resultKey = 'flight-sec-check.result';
const pages = {
  flight: '/',
  entry: '/entry',
  ready: '/ready',
  lookup: '/lookup',
  result: '/result'
};
const page = document.body.dataset.page;
const digitsOnly = /^[0-9]+$/;
const maxDigits = 3;
const faceCopy = {
  en: {
    before: 'You can use the ', after: ' lane',
    benefit: 'No passport or boarding pass required'
  },
  'zh-Hans': {
    before: '您可以使用 ', after: ' 通道',
    benefit: '无需护照和登机牌'
  },
  ja: {
    before: '', after: ' レーンをご利用いただけます',
    benefit: 'パスポートと搭乗券の提示は不要です'
  }
};

function go(destination) {
  window.location.replace(pages[destination]);
}

function loadSession() {
  try {
    const saved = JSON.parse(localStorage.getItem(sessionKey));
    if (saved && /^NH[0-9]+$/.test(saved.flight) &&
        ['entry', 'ready', 'lookup'].includes(saved.stage) && Array.isArray(saved.codes)) {
      return {
        flight: saved.flight,
        stage: saved.stage,
        codes: saved.codes.filter(code => typeof code === 'string' && digitsOnly.test(code))
      };
    }
  } catch {
    // An unavailable or unreadable session cannot be resumed.
  }
  return null;
}

function saveSession(session) {
  try {
    localStorage.setItem(sessionKey, JSON.stringify(session));
    return true;
  } catch {
    document.getElementById('storage-error').hidden = false;
    return false;
  }
}

function showFlight(flight) {
  document.querySelector('[data-flight]').textContent = flight;
}

function connectReset() {
  document.querySelector('[data-reset]').addEventListener('click', () => {
    try {
      sessionStorage.removeItem(resultKey);
      localStorage.removeItem(sessionKey);
    } catch {
      const error = document.getElementById('storage-error');
      error.textContent = 'Enable browser storage.';
      error.hidden = false;
      return;
    }
    go('flight');
  });
}

function connectKeypad(onSubmit) {
  const form = document.getElementById('number-form');
  const numberPad = form.querySelector('[data-number-pad]');
  const numberKeys = form.querySelector('[data-keypad]');
  const progress = page === 'lookup' ? '' : `
      <span class="digit-progress" aria-hidden="true">${'<span data-digit-dot></span>'.repeat(maxDigits)}</span>
  `;
  numberPad.innerHTML = `
    <div class="readout">
      <span class="prefix" id="flight-prefix" hidden></span>
      <output class="digits" id="number-display" aria-label="Current number, up to ${maxDigits} digits"></output>
      ${progress}
      <button class="delete" type="button" aria-label="Delete last digit">⌫</button>
    </div>
  `;
  const prefix = numberPad.querySelector('.prefix');
  if (numberPad.dataset.prefix) {
    prefix.textContent = numberPad.dataset.prefix;
    prefix.hidden = false;
  }
  const display = numberPad.querySelector('output');
  const digitDots = numberPad.querySelectorAll('[data-digit-dot]');
  const remove = numberPad.querySelector('.delete');
  const submit = form.querySelector('button[type="submit"]');
  let value = '';

  function update(next) {
    value = next;
    display.textContent = value || '—';
    display.toggleAttribute('data-empty', !value);
    digitDots.forEach((dot, index) => dot.toggleAttribute('data-filled', index < value.length));
    const isFull = value.length === maxDigits;
    numberKeys.toggleAttribute('data-full', isFull);
    for (const key of numberKeys.children) {
      key.setAttribute('aria-disabled', String(isFull));
    }
    submit.disabled = !value;
    remove.disabled = !value;
  }

  function addDigit(digit) {
    if (value.length < maxDigits) update(value + digit);
  }

  for (const digit of '1234567890') {
    const key = document.createElement('button');
    key.type = 'button';
    key.className = 'digit';
    key.textContent = digit;
    key.addEventListener('click', () => addDigit(digit));
    numberKeys.append(key);
  }

  remove.addEventListener('click', () => update(value.slice(0, -1)));
  form.addEventListener('submit', event => {
    event.preventDefault();
    if (value) onSubmit(value, () => update(''));
  });
  document.addEventListener('keydown', event => {
    if (event.ctrlKey || event.altKey || event.metaKey || event.isComposing) return;
    if (/^[0-9]$/.test(event.key)) {
      event.preventDefault();
      addDigit(event.key);
    } else if (event.key === 'Backspace') {
      event.preventDefault();
      update(value.slice(0, -1));
    } else if (event.key === 'Enter' && !event.target.closest?.('button') && value) {
      event.preventDefault();
      form.requestSubmit();
    }
  });
  update('');
  return () => value;
}

function initEntry(session) {
  showFlight(session.flight);
  connectReset();
  const codes = new Set(session.codes);
  const status = document.getElementById('entry-status');
  const savedCount = () => codes.size + ' saved';
  status.textContent = savedCount();
  let saveFeedback;

  function saveCodes(value, stage) {
    const next = new Set(codes);
    if (value) next.add(value);
    if (!saveSession({ ...session, stage, codes: [...next] })) return false;
    if (value) codes.add(value);
    return true;
  }

  const pendingValue = connectKeypad((value, clear) => {
    const duplicate = codes.has(value);
    if (saveCodes(value, 'entry')) {
      status.textContent = savedCount() + ' · ' + (duplicate ? value + ' already saved' : value);
      clear();
      saveFeedback?.cancel();
      saveFeedback = undefined;
      if (!duplicate && typeof status.animate === 'function' &&
          !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
        saveFeedback = status.animate([
          { opacity: 0.9, transform: 'translateY(2px)' },
          { opacity: 1, transform: 'translateY(0)' }
        ], { duration: 140, easing: 'ease-out' });
      }
    }
  });

  document.getElementById('finish').addEventListener('click', () => {
    if (saveCodes(pendingValue(), 'ready')) go('ready');
  });
}

function initReady(session) {
  showFlight(session.flight);
  connectReset();
  document.getElementById('ready-count').textContent = String(new Set(session.codes).size);
  document.getElementById('start-check').addEventListener('click', () => {
    if (saveSession({ ...session, stage: 'lookup' })) go('lookup');
  });
}

function initLookup(session) {
  showFlight(session.flight);
  connectReset();
  connectKeypad(code => {
    try {
      sessionStorage.setItem(resultKey, JSON.stringify({ flight: session.flight, code }));
    } catch {
      document.getElementById('storage-error').hidden = false;
      return;
    }
    go('result');
  });
}

function initResult(session) {
  let receipt;
  try {
    receipt = JSON.parse(sessionStorage.getItem(resultKey));
  } catch {
    // Without a current lookup, return to the lookup page.
  }
  if (!receipt || receipt.flight !== session.flight ||
      typeof receipt.code !== 'string' || !digitsOnly.test(receipt.code)) {
    go('lookup');
    return;
  }

  const matched = session.codes.includes(receipt.code);
  const resultScreen = document.getElementById('result-screen');
  const passengerScreen = document.getElementById('passenger-screen');
  const themeColor = document.querySelector('meta[name="theme-color"]');
  document.body.dataset.match = String(matched);
  const resultColor = getComputedStyle(document.body).backgroundColor;
  themeColor.content = resultColor;
  showFlight(session.flight);
  const title = document.getElementById('result-title');
  title.textContent = matched ? 'OK' : 'PSPT CHECK';
  document.getElementById('result-code').textContent = receipt.code;
  resultScreen.hidden = false;
  title.focus();

  document.getElementById('result-next').addEventListener('click', () => {
    try {
      sessionStorage.removeItem(resultKey);
    } catch {
      // Checking another number can still continue in this tab.
    }
    go('lookup');
  });

  if (!matched) return;
  const faceLanguage = document.getElementById('face-language');
  const faceMessages = document.querySelectorAll('[data-face-copy]');
  const updateFaceCopy = () => {
    const language = faceLanguage.value;
    const { before, after, benefit } = faceCopy[language];
    for (const message of faceMessages) {
      message.lang = language;
      message.querySelector('[data-face-before]').textContent = before;
      message.querySelector('[data-face-after]').textContent = after;
      message.querySelector('[data-face-benefit]').textContent = benefit;
    }
  };
  faceLanguage.value = 'en';
  updateFaceCopy();
  faceLanguage.addEventListener('change', updateFaceCopy);
  document.getElementById('face-preview').hidden = false;
  document.getElementById('face-actions').hidden = false;
  const showPassenger = document.getElementById('show-passenger');

  showPassenger.addEventListener('click', () => {
    resultScreen.hidden = true;
    passengerScreen.hidden = false;
    document.body.setAttribute('data-passenger', '');
    themeColor.content = '#f3f3f1';
    document.getElementById('passenger-title').focus();
  });

  document.getElementById('back-to-result').addEventListener('click', () => {
    passengerScreen.hidden = true;
    resultScreen.hidden = false;
    document.body.removeAttribute('data-passenger');
    themeColor.content = resultColor;
    showPassenger.focus();
  });
}

const session = loadSession();
const stage = session?.stage ?? 'flight';
if (page === 'result' && stage === 'lookup') {
  initResult(session);
} else if (page !== stage) {
  go(stage);
} else if (page === 'flight') {
  connectKeypad(suffix => {
    if (saveSession({ flight: 'NH' + suffix, stage: 'entry', codes: [] })) go('entry');
  });
} else if (page === 'entry') {
  initEntry(session);
} else if (page === 'ready') {
  initReady(session);
} else {
  initLookup(session);
}
