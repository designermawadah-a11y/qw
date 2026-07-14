// State variables
let guests = [];
let events = [];
let currentEventId = '';
let settings = {
  eventName: "تحميل...",
  whatsappTemplate: "",
  cardTemplateUrl: "",
  cardConfig: {
    showName: true,
    nameX: 250,
    nameY: 350,
    nameSize: 28,
    nameColor: "#d4af37",
    nameFont: "Tajawal",
    qrX: 225,
    qrY: 480,
    qrSize: 150,
    qrFgColor: "#000000",
    qrBgType: "white",
    qrBgColor: "#ffffff"
  }
};
let currentFilter = 'all';
let templateImage = null; // HTMLImageElement
let qrScanner = null;

// Dynamic API Base URL to allow running directly from file:// protocol
const API_BASE = window.location.protocol.startsWith('http') ? '' : 'http://localhost:3000';

// Drag and drop state
let isDragging = false;
let dragTarget = null; // 'name' or 'qr'
let dragStartOffset = { x: 0, y: 0 };
let canvasElement = null;

// Admin page states
let adminUsers = [];

// Document Ready
document.addEventListener("DOMContentLoaded", () => {
  // Initialize Lucide icons
  lucide.createIcons();
  
  // Check if user is logged in
  checkSession();

  // Setup live preview input events
  setupConfigListeners();

  // Setup drag and drop for canvas
  canvasElement = document.getElementById('card-designer-canvas');
  if (canvasElement) {
    canvasElement.addEventListener('mousedown', startDrag);
    canvasElement.addEventListener('mousemove', drag);
    canvasElement.addEventListener('mouseup', endDrag);
    canvasElement.addEventListener('mouseleave', endDrag);

    canvasElement.addEventListener('touchstart', (e) => {
      if (e.touches.length === 1) {
        startDrag(e.touches[0]);
        e.preventDefault();
      }
    }, { passive: false });
    canvasElement.addEventListener('touchmove', (e) => {
      if (isDragging && e.touches.length === 1) {
        drag(e.touches[0]);
        e.preventDefault();
      }
    }, { passive: false });
    canvasElement.addEventListener('touchend', endDrag);
    canvasElement.addEventListener('touchcancel', endDrag);
  }
});

// ---------------- AUTHENTICATION CLIENT FLOW ----------------

function getAuthHeaders() {
  const token = localStorage.getItem('duyoufi_token');
  return {
    'Content-Type': 'application/json',
    'Authorization': token ? `Bearer ${token}` : ''
  };
}

async function checkSession() {
  const token = localStorage.getItem('duyoufi_token');
  const userJson = localStorage.getItem('duyoufi_user');

  if (!token || !userJson) {
    handleLogout();
    return;
  }

  try {
    const user = JSON.parse(userJson);
    
    // Hide login screen, show application layout
    document.getElementById('login-screen').classList.add('hidden');
    document.getElementById('app-screen').classList.remove('hidden');

    // Display profile info
    document.getElementById('current-user-full-name').textContent = user.name;
    
    const roleBadge = document.getElementById('current-user-role-badge');
    if (user.role === 'admin') {
      roleBadge.textContent = 'مدير النظام 🛡️';
      roleBadge.style.color = '#3b82f6';
      document.getElementById('nav-admin-link').classList.remove('hidden');
    } else {
      roleBadge.textContent = 'منظم الحفل ✨';
      roleBadge.style.color = 'var(--primary)';
      document.getElementById('nav-admin-link').classList.add('hidden');
    }

    // Load events first
    await fetchEvents();

    if (user.role === 'admin') {
      fetchAdminStats();
      fetchAdminUsers();
    }

    // Default route
    switchTab('dashboard');

  } catch (e) {
    console.error("Session parse error", e);
    handleLogout();
  }
}

async function handleLogin(e) {
  e.preventDefault();
  const usernameInput = document.getElementById('login-username');
  const passwordInput = document.getElementById('login-password');
  const errorAlert = document.getElementById('login-error-alert');
  const loginBtn = document.getElementById('btn-login-submit');

  const username = usernameInput.value.trim();
  const password = passwordInput.value;

  if (!username || !password) return;

  errorAlert.classList.add('hidden');
  loginBtn.disabled = true;
  loginBtn.innerHTML = '<span class="spinner" style="width: 20px; height: 20px; border-width: 2px; display: inline-block;"></span> جاري التحقق...';

  try {
    const res = await fetch(`${API_BASE}/api/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username, password })
    });

    const data = await res.json();

    if (res.ok) {
      localStorage.setItem('duyoufi_token', data.token);
      localStorage.setItem('duyoufi_user', JSON.stringify(data.user));
      
      usernameInput.value = '';
      passwordInput.value = '';
      
      await checkSession();
    } else {
      errorAlert.textContent = data.error || "اسم المستخدم أو كلمة المرور غير صحيحة";
      errorAlert.classList.remove('hidden');
    }
  } catch (err) {
    console.error("Login request error:", err);
    errorAlert.textContent = "تعذر الاتصال بالخادم. يرجى التأكد من تشغيل السيرفر";
    errorAlert.classList.remove('hidden');
  } finally {
    loginBtn.disabled = false;
    loginBtn.innerHTML = '<i data-lucide="log-in"></i> تسجيل الدخول';
    lucide.createIcons();
  }
}

function handleLogout() {
  localStorage.removeItem('duyoufi_token');
  localStorage.removeItem('duyoufi_user');
  localStorage.removeItem('current_event_id');

  // Stop camera scanning if active
  stopScanner();

  // Show login screen, hide app layout
  document.getElementById('login-screen').classList.remove('hidden');
  document.getElementById('app-screen').classList.add('hidden');
  document.getElementById('login-error-alert').classList.add('hidden');

  // Reset states
  guests = [];
  events = [];
  currentEventId = '';
  adminUsers = [];
  templateImage = null;
}

// Global API error handler
function handleApiError(res, data) {
  if (res.status === 401) {
    alert(data.error || "انتهت جلسة العمل، يرجى تسجيل الدخول مجدداً");
    handleLogout();
    return true;
  }
  if (res.status === 403 && data.expired) {
    const errorAlert = document.getElementById('login-error-alert');
    errorAlert.textContent = data.error;
    errorAlert.classList.remove('hidden');
    handleLogout();
    return true;
  }
  if (res.status === 403) {
    alert(data.error || "غير مصرح لك بإجراء هذه العملية");
    return true;
  }
  return false;
}

// Switch Dashboard Tabs
function switchTab(tabId) {
  document.querySelectorAll('.tab-content').forEach(el => el.classList.remove('active'));
  document.querySelectorAll('.nav-link').forEach(el => el.classList.remove('active'));

  document.getElementById(`tab-${tabId}`).classList.add('active');
  
  const activeLink = document.querySelector(`.nav-link[href="#${tabId}"]`);
  if (activeLink) activeLink.classList.add('active');

  const titles = {
    'dashboard': 'لوحة التحكم',
    'guests': 'إدارة المدعوين',
    'designer': 'تصميم بطاقة الدعوة',
    'scanner': 'تسجيل الحضور (الباركود)',
    'settings': 'الإعدادات والرسائل',
    'admin': 'إدارة حسابات المستخدمين'
  };
  document.getElementById('page-title').textContent = titles[tabId] || 'لوحة التحكم';

  if (tabId === 'designer') {
    drawPreviewCard();
  } else if (tabId === 'scanner') {
    listCameras();
  } else if (tabId === 'admin') {
    fetchAdminStats();
    fetchAdminUsers();
  } else {
    stopScanner();
  }
}

// ---------------- EVENTS MANAGEMENT ----------------

async function fetchEvents() {
  try {
    const res = await fetch(`${API_BASE}/api/events`, {
      headers: getAuthHeaders()
    });
    const data = await res.json();
    if (handleApiError(res, data)) return;

    events = data;
    populateEventSelect();

    if (events.length > 0) {
      // Restore previous or select first
      const savedEventId = localStorage.getItem('current_event_id');
      const eventExists = events.some(e => e.id === savedEventId);
      
      if (savedEventId && eventExists) {
        currentEventId = savedEventId;
      } else {
        currentEventId = events[0].id;
        localStorage.setItem('current_event_id', currentEventId);
      }
      
      document.getElementById('active-event-select').value = currentEventId;
      
      // Load current event data
      await loadActiveEventData();
    } else {
      currentEventId = '';
      document.getElementById('current-event-name').textContent = "لا توجد مناسبات مسجلة";
    }
  } catch (err) {
    console.error("Error fetching events:", err);
  }
}

function populateEventSelect() {
  const select = document.getElementById('active-event-select');
  select.innerHTML = '';
  
  events.forEach(e => {
    const opt = document.createElement('option');
    opt.value = e.id;
    opt.textContent = e.name;
    select.appendChild(opt);
  });
}

async function handleEventSwitch(eventId) {
  currentEventId = eventId;
  localStorage.setItem('current_event_id', eventId);
  await loadActiveEventData();
  
  // Redraw card preview if designer is open
  if (document.getElementById('tab-designer').classList.contains('active')) {
    drawPreviewCard();
  }
}

async function loadActiveEventData() {
  if (!currentEventId) return;
  
  await fetchSettings();
  await fetchGuests();
  await fetchUsage();
}

function openCreateEventModal() {
  document.getElementById('event-create-modal').classList.add('active');
  document.getElementById('new-event-name').value = '';
}

function closeCreateEventModal() {
  document.getElementById('event-create-modal').classList.remove('active');
}

async function handleCreateEventSubmit(e) {
  e.preventDefault();
  const nameInput = document.getElementById('new-event-name');
  const name = nameInput.value.trim();

  if (!name) return;

  try {
    const res = await fetch(`${API_BASE}/api/events`, {
      method: 'POST',
      headers: getAuthHeaders(),
      body: JSON.stringify({ name })
    });
    
    const data = await res.json();
    if (handleApiError(res, data)) return;

    if (res.ok) {
      closeCreateEventModal();
      await fetchEvents();
      // Switch to newly created event
      currentEventId = data.id;
      localStorage.setItem('current_event_id', data.id);
      document.getElementById('active-event-select').value = data.id;
      await loadActiveEventData();
      alert("تم إنشاء المناسبة الجديدة بنجاح!");
    } else {
      alert("خطأ: " + data.error);
    }
  } catch (err) {
    console.error("Error creating event:", err);
  }
}

// ---------------- SERVER API FETCHES ----------------

async function fetchSettings() {
  if (!currentEventId) return;
  try {
    const res = await fetch(`${API_BASE}/api/settings?eventId=${currentEventId}`, {
      headers: getAuthHeaders()
    });
    const data = await res.json();
    
    if (handleApiError(res, data)) return;
    
    settings = data;
    
    document.getElementById('current-event-name').textContent = settings.eventName;
    document.getElementById('settings-event-name').value = settings.eventName;
    document.getElementById('settings-whatsapp-template').value = settings.whatsappTemplate;
    
    // Bind advanced RSVP settings
    document.getElementById('settings-location-url').value = settings.locationUrl || "";
    
    if (settings.rsvpDeadline) {
      const deadlineDate = new Date(settings.rsvpDeadline);
      const tzOffset = deadlineDate.getTimezoneOffset() * 60000;
      const localISOTime = (new Date(deadlineDate - tzOffset)).toISOString().slice(0, 16);
      document.getElementById('settings-rsvp-deadline').value = localISOTime;
    } else {
      document.getElementById('settings-rsvp-deadline').value = "";
    }
    
    document.getElementById('settings-attending-msg').value = settings.attendingMessage || "";
    document.getElementById('settings-non-attending-msg').value = settings.nonAttendingMessage || "";
    document.getElementById('settings-show-deadline').checked = settings.showDeadline !== false;
    document.getElementById('settings-deadline-calendar').value = settings.deadlineCalendarType || "gregorian";
    document.getElementById('settings-deadline-label').value = settings.deadlineLabel || "آخر موعد لتأكيد الحضور هو:";
    document.getElementById('settings-default-scans').value = settings.defaultAllowedScans || 1;
    document.getElementById('settings-scans-exceeded-msg').value = settings.scansExceededMessage || "";

    loadConfigToInputs(settings.cardConfig);
    
    if (settings.cardTemplateUrl) {
      const fullUrl = settings.cardTemplateUrl.startsWith('http') ? settings.cardTemplateUrl : `${API_BASE}${settings.cardTemplateUrl}`;
      loadTemplateImage(fullUrl);
    } else {
      templateImage = null;
      document.getElementById('canvas-placeholder').classList.remove('hidden');
      const canvas = document.getElementById('card-designer-canvas');
      const ctx = canvas.getContext('2d');
      ctx.clearRect(0, 0, canvas.width, canvas.height);
    }
  } catch (err) {
    console.error("Error fetching settings:", err);
  }
}

async function fetchGuests() {
  if (!currentEventId) return;
  try {
    const res = await fetch(`${API_BASE}/api/guests?eventId=${currentEventId}`, {
      headers: getAuthHeaders()
    });
    const data = await res.json();

    if (handleApiError(res, data)) return;

    guests = data;
    updateDashboardStats();
    renderGuestsTable();
  } catch (err) {
    console.error("Error fetching guests:", err);
  }
}

async function fetchUsage() {
  try {
    const res = await fetch(`${API_BASE}/api/users/usage`, {
      headers: getAuthHeaders()
    });
    const data = await res.json();
    if (handleApiError(res, data)) return;

    const used = data.used;
    const max = data.max;
    
    document.getElementById('usage-summary-text').textContent = `${used} / ${max} باركود`;
    
    const percentage = max > 0 ? Math.min(100, Math.round((used / max) * 100)) : 0;
    const progressBar = document.getElementById('usage-progress-bar');
    progressBar.style.width = `${percentage}%`;

    // Apply alert coloring based on usage
    if (percentage > 90) {
      progressBar.style.background = 'var(--danger)';
    } else if (percentage > 75) {
      progressBar.style.background = 'var(--warning)';
    } else {
      progressBar.style.background = 'var(--primary)';
    }

    const subEndDisplay = document.getElementById('subscription-end-display');
    if (subEndDisplay && data.subscriptionEnd) {
      const subDate = new Date(data.subscriptionEnd);
      const gregStr = subDate.toLocaleDateString('ar-SA', { year: 'numeric', month: '2-digit', day: '2-digit', calendar: 'gregory' });
      const hijriStr = subDate.toLocaleDateString('ar-SA', { year: 'numeric', month: 'long', day: 'numeric', calendar: 'islamic-umalqura' }) + " هـ";
      subEndDisplay.innerHTML = `<i data-lucide="shield-alert" style="width:14px; height:14px; display:inline-block; vertical-align:middle; margin-left:4px; color:var(--primary);"></i> ينتهي الاشتراك في: <strong style="color:var(--text);">${gregStr} مـ</strong> (الموافق: <strong style="color:var(--text);">${hijriStr}</strong>)`;
      lucide.createIcons();
    }
  } catch (err) {
    console.error("Error fetching usage stats:", err);
  }
}

// Load Image template
function loadTemplateImage(url) {
  templateImage = new Image();
  templateImage.crossOrigin = "anonymous";
  templateImage.src = url;
  templateImage.onload = () => {
    document.getElementById('canvas-placeholder').classList.add('hidden');
    drawPreviewCard();
  };
  templateImage.onerror = () => {
    console.error("Error loading template image");
    document.getElementById('canvas-placeholder').innerHTML = `
      <i data-lucide="alert-circle" size="48" style="color: var(--danger);"></i>
      <p>فشل تحميل صورة القالب. الرجاء رفع صورة أخرى.</p>
    `;
    lucide.createIcons();
  };
}

// ---------------- DASHBOARD CALCULATIONS ----------------

function updateDashboardStats() {
  const total = guests.length;
  const attending = guests.filter(g => g.status === 'attending').length;
  const nonattending = guests.filter(g => g.status === 'non-attending').length;
  const pending = guests.filter(g => g.status === 'pending').length;
  const checkedIn = guests.filter(g => g.checked_in).length;
  const notCheckedIn = total - checkedIn;

  // Calculate percentages (out of total guests)
  const attendingPct = total > 0 ? Math.round((attending / total) * 100) : 0;
  const nonattendingPct = total > 0 ? Math.round((nonattending / total) * 100) : 0;
  const pendingPct = total > 0 ? Math.round((pending / total) * 100) : 0;
  
  const checkedInPct = total > 0 ? Math.round((checkedIn / total) * 100) : 0;
  const notCheckedInPct = total > 0 ? Math.round((notCheckedIn / total) * 100) : 0;

  // Populate RSVP table
  document.getElementById('tbl-rsvp-attending').textContent = attending;
  document.getElementById('tbl-rsvp-attending-pct').textContent = `${attendingPct}%`;
  document.getElementById('tbl-rsvp-declined').textContent = nonattending;
  document.getElementById('tbl-rsvp-declined-pct').textContent = `${nonattendingPct}%`;
  document.getElementById('tbl-rsvp-pending').textContent = pending;
  document.getElementById('tbl-rsvp-pending-pct').textContent = `${pendingPct}%`;
  document.getElementById('tbl-rsvp-total').textContent = total;

  // Populate Entry table
  document.getElementById('tbl-entry-checkedin').textContent = checkedIn;
  document.getElementById('tbl-entry-checkedin-pct').textContent = `${checkedInPct}%`;
  document.getElementById('tbl-entry-remaining').textContent = notCheckedIn;
  document.getElementById('tbl-entry-remaining-pct').textContent = `${notCheckedInPct}%`;
  document.getElementById('tbl-entry-total').textContent = total;
}

// ---------------- GUEST MANAGEMENT ----------------

async function addGuest(e) {
  e.preventDefault();
  if (!currentEventId) {
    alert("يرجى اختيار أو إنشاء مناسبة أولاً");
    return;
  }

  const nameInput = document.getElementById('add-guest-name');
  const phoneInput = document.getElementById('add-guest-phone');
  const scansInput = document.getElementById('add-guest-scans');
  
  const name = nameInput.value.trim();
  let phone = phoneInput.value.trim();
  const allowedScans = scansInput.value ? parseInt(scansInput.value) : undefined;

  if (!name) return;

  if (phone && phone.startsWith('05')) {
    phone = '966' + phone.substring(1);
  }

  try {
    const res = await fetch(`${API_BASE}/api/guests`, {
      method: 'POST',
      headers: getAuthHeaders(),
      body: JSON.stringify({ name, phone, eventId: currentEventId, allowedScans })
    });
    
    const data = await res.json();
    if (handleApiError(res, data)) return;

    if (res.ok) {
      nameInput.value = '';
      phoneInput.value = '';
      scansInput.value = '';
      await fetchGuests();
      await fetchUsage();
    } else {
      alert("خطأ: " + data.error);
    }
  } catch (err) {
    console.error("Error adding guest:", err);
  }
}

async function addBulkGuests(e) {
  e.preventDefault();
  if (!currentEventId) {
    alert("يرجى اختيار أو إنشاء مناسبة أولاً");
    return;
  }

  const bulkInput = document.getElementById('bulk-names');
  const scansInput = document.getElementById('bulk-scans');
  const rawText = bulkInput.value.trim();
  const allowedScans = scansInput.value ? parseInt(scansInput.value) : undefined;

  if (!rawText) return;

  const lines = rawText.split('\n');
  const names = [];

  lines.forEach(line => {
    const parts = line.split(',');
    if (parts[0]) {
      let name = parts[0].trim();
      let phone = parts[1] ? parts[1].trim() : "";
      if (phone && phone.startsWith('05')) {
        phone = '966' + phone.substring(1);
      }
      names.push({ name, phone, allowedScans });
    }
  });

  try {
    const res = await fetch(`${API_BASE}/api/guests/bulk`, {
      method: 'POST',
      headers: getAuthHeaders(),
      body: JSON.stringify({ names, eventId: currentEventId })
    });

    const data = await res.json();
    if (handleApiError(res, data)) return;

    if (res.ok) {
      bulkInput.value = '';
      scansInput.value = '';
      await fetchGuests();
      await fetchUsage();
      alert(data.message);
    } else {
      alert("عذراً: " + data.error);
    }
  } catch (err) {
    console.error("Error uploading bulk guests:", err);
  }
}

async function toggleCheckIn(guestId, checkedIn) {
  try {
    const res = await fetch(`${API_BASE}/api/guests/checkin/${guestId}`, {
      method: 'PUT',
      headers: getAuthHeaders(),
      body: JSON.stringify({ checked_in: checkedIn })
    });
    const data = await res.json();
    
    if (handleApiError(res, data)) {
      await fetchGuests();
      return;
    }

    if (res.ok) {
      const idx = guests.findIndex(g => g.id === guestId);
      if (idx !== -1) {
        guests[idx].checked_in = checkedIn;
        updateDashboardStats();
      }
    }
  } catch (err) {
    console.error("Error toggling check-in:", err);
  }
}

async function deleteGuest(guestId, guestName) {
  if (!confirm(`هل أنت متأكد من حذف المدعو "${guestName}"؟`)) return;

  try {
    const res = await fetch(`${API_BASE}/api/guests/${guestId}`, {
      method: 'DELETE',
      headers: getAuthHeaders()
    });
    const data = await res.json();
    
    if (handleApiError(res, data)) return;

    if (res.ok) {
      await fetchGuests();
      await fetchUsage();
    }
  } catch (err) {
    console.error("Error deleting guest:", err);
  }
}

function setGuestFilter(btn, filterValue) {
  document.querySelectorAll('.filter-btn').forEach(b => b.classList.remove('active'));
  btn.classList.add('active');
  currentFilter = filterValue;
  renderGuestsTable();
}

function filterGuests() {
  renderGuestsTable();
}

function renderGuestsTable() {
  const searchQuery = document.getElementById('search-guests').value.toLowerCase().trim();
  const tbody = document.getElementById('guests-table-body');
  tbody.innerHTML = '';

  const userJson = localStorage.getItem('duyoufi_user');
  let allowDelete = true;
  let allowEdit = true;
  if (userJson) {
    const sessionUser = JSON.parse(userJson);
    allowDelete = sessionUser.role === 'admin' || sessionUser.allowDeleteGuests !== false;
    allowEdit = sessionUser.role === 'admin' || sessionUser.allowEditGuests !== false;
  }

  const filtered = guests.filter(g => {
    const matchesSearch = g.name.toLowerCase().includes(searchQuery) || g.phone.includes(searchQuery);
    
    let matchesStatus = true;
    if (currentFilter === 'pending') matchesStatus = g.status === 'pending';
    else if (currentFilter === 'attending') matchesStatus = g.status === 'attending';
    else if (currentFilter === 'non-attending') matchesStatus = g.status === 'non-attending';
    else if (currentFilter === 'checked-in') matchesStatus = g.checked_in === true;

    return matchesSearch && matchesStatus;
  });

  document.getElementById('filtered-count').textContent = `عرض ${filtered.length} من أصل ${guests.length} مدعو`;

  if (filtered.length === 0) {
    tbody.innerHTML = `
      <tr>
        <td colspan="6" style="text-align: center; padding: 2rem; color: var(--text-muted);">
          لا يوجد مدعوون يطابقون خيارات التصفية والبحث
        </td>
      </tr>
    `;
    return;
  }

  const origin = window.location.protocol.startsWith('http') ? window.location.origin : 'http://localhost:3000';

  filtered.forEach(g => {
    let rsvpBadgeClass = 'badge-pending';
    let rsvpText = 'بانتظار الرد';
    if (g.status === 'attending') {
      rsvpBadgeClass = 'badge-attending';
      rsvpText = 'سأحضر';
    } else if (g.status === 'non-attending') {
      rsvpBadgeClass = 'badge-non-attending';
      rsvpText = 'لن أحضر';
    }

    const rsvpLink = `${origin}/rsvp.html?id=${g.id}`;
    const encodedMessage = encodeURIComponent(generateWhatsAppMessage(g, rsvpLink));
    const waUrl = `https://wa.me/${g.phone ? g.phone.replace(/[^0-9]/g, '') : ''}?text=${encodedMessage}`;

    let actionsHtml = `
      <a href="${waUrl}" target="_blank" class="action-icon-btn whatsapp-btn" title="إرسال عبر واتساب">
        <i data-lucide="message-circle"></i>
      </a>
      <button class="action-icon-btn copy-btn" onclick="copyToClipboard('${rsvpLink}')" title="نسخ رابط الدعوة" style="color: #06b6d4; background-color: rgba(6, 182, 212, 0.05); border-color: rgba(6, 182, 212, 0.1);">
        <i data-lucide="copy"></i>
      </button>
      <button class="action-icon-btn download-btn" onclick="downloadSingleCard('${g.id}', '${escapeQuote(g.name)}')" title="تحميل البطاقة كاملة">
        <i data-lucide="download"></i>
      </button>
      <button class="action-icon-btn download-btn" onclick="downloadSingleQrOnly('${g.id}', '${escapeQuote(g.name)}')" title="تحميل الباركود فقط (PNG)" style="color: var(--accent); background-color: rgba(168, 85, 247, 0.05); border-color: rgba(168, 85, 247, 0.1);">
        <i data-lucide="qr-code"></i>
      </button>
    `;

    if (allowEdit) {
      actionsHtml += `
        <button class="action-icon-btn download-btn" onclick="openEditGuestModal('${g.id}', '${escapeQuote(g.name)}', '${escapeQuote(g.phone || "")}', ${g.allowedScans || 1})" title="تعديل بيانات الضيف" style="color: var(--primary);">
          <i data-lucide="edit-3"></i>
        </button>
      `;
    }

    if (allowDelete) {
      actionsHtml += `
        <button class="action-icon-btn delete-btn" onclick="deleteGuest('${g.id}', '${escapeQuote(g.name)}')" title="حذف المدعو">
          <i data-lucide="trash-2"></i>
        </button>
      `;
    }

    const tr = document.createElement('tr');
    tr.innerHTML = `
      <td>
        <div style="font-weight: 700;">${escapeHtml(g.name)}</div>
        <div style="font-size: 0.75rem; color: var(--text-muted)">الرمز: ${g.id}</div>
      </td>
      <td>${g.phone ? escapeHtml(g.phone) : '<span style="color: var(--text-muted)">لا يوجد</span>'}</td>
      <td><span class="badge ${rsvpBadgeClass}">${rsvpText}</span></td>
      <td>
        <label style="cursor: pointer; display: inline-flex; align-items: center; gap: 0.5rem;">
          <input type="checkbox" ${g.checked_in ? 'checked' : ''} onchange="toggleCheckIn('${g.id}', this.checked)" style="accent-color: var(--primary); transform: scale(1.15);">
          <span class="badge ${g.checked_in ? 'badge-checked-in' : 'badge-not-checked'}">
            ${g.checked_in ? `دخل القاعة (${g.scanCount || 0} / ${g.allowedScans || 1})` : `لم يحضر بعد (0 / ${g.allowedScans || 1})`}
          </span>
        </label>
      </td>
      <td>
        <a href="${rsvpLink}" target="_blank" style="color: var(--primary); text-decoration: underline; font-size: 0.85rem;">افتح الرابط 🔗</a>
      </td>
      <td>
        <div class="table-actions-cell">
          ${actionsHtml}
        </div>
      </td>
    `;
    tbody.appendChild(tr);
  });

  lucide.createIcons();
}

function generateWhatsAppMessage(guest, link) {
  let template = settings.whatsappTemplate;
  template = template.replace(/{name}/g, guest.name);
  template = template.replace(/{link}/g, link);
  template = template.replace(/{event_name}/g, settings.eventName);
  return template;
}

// ---------------- CARD DESIGNER CANVAS RENDERING ----------------

function setupConfigListeners() {
  const inputs = ['config-name-x', 'config-name-y', 'config-name-size', 'config-qr-x', 'config-qr-y', 'config-qr-size'];
  inputs.forEach(id => {
    const input = document.getElementById(id);
    if (input) {
      input.addEventListener('input', () => {
        const valSpan = document.getElementById(id.replace('config', 'val'));
        if (valSpan) valSpan.textContent = input.value;
      });
    }
  });
}

function loadConfigToInputs(config) {
  if (!config) return;
  document.getElementById('config-show-name').checked = config.showName !== false;
  document.getElementById('config-name-x').value = config.nameX;
  document.getElementById('val-name-x').textContent = config.nameX;

  document.getElementById('config-name-y').value = config.nameY;
  document.getElementById('val-name-y').textContent = config.nameY;

  document.getElementById('config-name-size').value = config.nameSize;
  document.getElementById('val-name-size').textContent = config.nameSize;

  document.getElementById('config-name-color').value = config.nameColor || "#d4af37";
  document.getElementById('config-name-color-hex').value = config.nameColor || "#d4af37";

  document.getElementById('config-qr-x').value = config.qrX;
  document.getElementById('val-qr-x').textContent = config.qrX;

  document.getElementById('config-qr-y').value = config.qrY;
  document.getElementById('val-qr-y').textContent = config.qrY;

  document.getElementById('config-qr-size').value = config.qrSize;
  document.getElementById('val-qr-size').textContent = config.qrSize;

  document.getElementById('config-qr-fg-color').value = config.qrFgColor || "#000000";
  document.getElementById('config-qr-fg-color-hex').value = config.qrFgColor || "#000000";

  document.getElementById('config-qr-bg-type').value = config.qrBgType || "white";
  document.getElementById('config-qr-bg-color').value = config.qrBgColor || "#ffffff";
  document.getElementById('config-qr-bg-color-hex').value = config.qrBgColor || "#ffffff";
  toggleQrBgType();
}

function updateColorHex(val) {
  if (val.match(/^#[0-9A-F]{6}$/i)) {
    document.getElementById('config-name-color').value = val;
    drawPreviewCard();
  }
}

function updateQrFgHex(val) {
  if (val.match(/^#[0-9A-F]{6}$/i)) {
    document.getElementById('config-qr-fg-color').value = val;
    drawPreviewCard();
  }
}

function updateQrBgHex(val) {
  if (val.match(/^#[0-9A-F]{6}$/i)) {
    document.getElementById('config-qr-bg-color').value = val;
    drawPreviewCard();
  }
}

function toggleQrBgType() {
  const type = document.getElementById('config-qr-bg-type').value;
  const wrapper = document.getElementById('qr-bg-color-picker-wrapper');
  if (type === 'custom') {
    wrapper.classList.remove('hidden');
  } else {
    wrapper.classList.add('hidden');
  }
}

function updateCardConfig() {
  settings.cardConfig.showName = document.getElementById('config-show-name').checked;
  settings.cardConfig.nameX = parseInt(document.getElementById('config-name-x').value);
  settings.cardConfig.nameY = parseInt(document.getElementById('config-name-y').value);
  settings.cardConfig.nameSize = parseInt(document.getElementById('config-name-size').value);
  settings.cardConfig.nameColor = document.getElementById('config-name-color').value;
  document.getElementById('config-name-color-hex').value = settings.cardConfig.nameColor;

  settings.cardConfig.qrX = parseInt(document.getElementById('config-qr-x').value);
  settings.cardConfig.qrY = parseInt(document.getElementById('config-qr-y').value);
  settings.cardConfig.qrSize = parseInt(document.getElementById('config-qr-size').value);

  settings.cardConfig.qrFgColor = document.getElementById('config-qr-fg-color').value;
  document.getElementById('config-qr-fg-color-hex').value = settings.cardConfig.qrFgColor;
  settings.cardConfig.qrBgType = document.getElementById('config-qr-bg-type').value;
  settings.cardConfig.qrBgColor = document.getElementById('config-qr-bg-color').value;
  document.getElementById('config-qr-bg-color-hex').value = settings.cardConfig.qrBgColor;

  drawPreviewCard();
}

// ---------------- CANVAS DRAG AND DROP HANDLERS ----------------

function startDrag(e) {
  if (!templateImage) return;
  const rect = canvasElement.getBoundingClientRect();
  const clickX = e.clientX - rect.left;
  const clickY = e.clientY - rect.top;
  
  const canvasX = (clickX / rect.width) * canvasElement.width;
  const canvasY = (clickY / rect.height) * canvasElement.height;

  const qX = settings.cardConfig.qrX;
  const qY = settings.cardConfig.qrY;
  const qSize = settings.cardConfig.qrSize;

  if (canvasX >= qX && canvasX <= qX + qSize && canvasY >= qY && canvasY <= qY + qSize) {
    isDragging = true;
    dragTarget = 'qr';
    dragStartOffset.x = canvasX - qX;
    dragStartOffset.y = canvasY - qY;
    canvasElement.style.cursor = 'grabbing';
    return;
  }

  if (settings.cardConfig.showName !== false) {
    const nX = settings.cardConfig.nameX;
    const nY = settings.cardConfig.nameY;
    const nSize = settings.cardConfig.nameSize;
    const textWidth = nSize * 7 * 0.65;
    const textHeight = nSize;

    if (canvasX >= nX - textWidth / 2 && canvasX <= nX + textWidth / 2 &&
        canvasY >= nY - textHeight / 2 && canvasY <= nY + textHeight / 2) {
      isDragging = true;
      dragTarget = 'name';
      dragStartOffset.x = canvasX - nX;
      dragStartOffset.y = canvasY - nY;
      canvasElement.style.cursor = 'grabbing';
      return;
    }
  }
}

function drag(e) {
  if (!isDragging || !dragTarget) return;
  const rect = canvasElement.getBoundingClientRect();
  const clickX = e.clientX - rect.left;
  const clickY = e.clientY - rect.top;
  
  const canvasX = (clickX / rect.width) * canvasElement.width;
  const canvasY = (clickY / rect.height) * canvasElement.height;

  if (dragTarget === 'qr') {
    let newX = Math.round(canvasX - dragStartOffset.x);
    let newY = Math.round(canvasY - dragStartOffset.y);
    
    newX = Math.max(0, Math.min(canvasElement.width - settings.cardConfig.qrSize, newX));
    newY = Math.max(0, Math.min(canvasElement.height - settings.cardConfig.qrSize, newY));

    settings.cardConfig.qrX = newX;
    settings.cardConfig.qrY = newY;

    document.getElementById('config-qr-x').value = newX;
    document.getElementById('val-qr-x').textContent = newX;
    document.getElementById('config-qr-y').value = newY;
    document.getElementById('val-qr-y').textContent = newY;
  } else if (dragTarget === 'name') {
    let newX = Math.round(canvasX - dragStartOffset.x);
    let newY = Math.round(canvasY - dragStartOffset.y);

    newX = Math.max(0, Math.min(canvasElement.width, newX));
    newY = Math.max(0, Math.min(canvasElement.height, newY));

    settings.cardConfig.nameX = newX;
    settings.cardConfig.nameY = newY;

    document.getElementById('config-name-x').value = newX;
    document.getElementById('val-name-x').textContent = newX;
    document.getElementById('config-name-y').value = newY;
    document.getElementById('val-name-y').textContent = newY;
  }

  drawPreviewCard();
}

function endDrag() {
  if (isDragging) {
    isDragging = false;
    dragTarget = null;
    canvasElement.style.cursor = 'default';
  }
}

async function uploadCardTemplate(input) {
  const file = input.files[0];
  if (!file) return;
  if (!currentEventId) {
    alert("يرجى اختيار مناسبة أولاً");
    return;
  }

  const statusDiv = document.getElementById('template-upload-status');
  statusDiv.innerHTML = '<span style="color: var(--warning)">جاري رفع الصورة...</span>';

  const formData = new FormData();
  formData.append('template', file);
  formData.append('eventId', currentEventId);

  try {
    const res = await fetch(`${API_BASE}/api/upload-template`, {
      method: 'POST',
      headers: { 'Authorization': getAuthHeaders().Authorization },
      body: formData
    });

    const data = await res.json();
    if (handleApiError(res, data)) return;

    if (res.ok) {
      statusDiv.innerHTML = `<span style="color: var(--success)">${data.message}</span>`;
      settings.cardTemplateUrl = data.url;
      const fullUrl = data.url.startsWith('http') ? data.url : `${API_BASE}${data.url}`;
      loadTemplateImage(fullUrl);
    } else {
      statusDiv.innerHTML = `<span style="color: var(--danger)">فشل رفع الملف</span>`;
    }
  } catch (err) {
    console.error("Error uploading card template:", err);
    statusDiv.innerHTML = `<span style="color: var(--danger)">حدث خطأ أثناء الاتصال</span>`;
  }
}

function drawPreviewCard() {
  const canvas = document.getElementById('card-designer-canvas');
  const ctx = canvas.getContext('2d');

  if (!templateImage) {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    return;
  }

  const width = 600;
  const height = Math.round((templateImage.height / templateImage.width) * width);
  canvas.width = width;
  canvas.height = height;

  document.getElementById('config-name-x').max = width;
  document.getElementById('config-name-y').max = height;
  document.getElementById('config-qr-x').max = width;
  document.getElementById('config-qr-y').max = height;

  ctx.drawImage(templateImage, 0, 0, width, height);

  if (settings.cardConfig.showName !== false) {
    ctx.save();
    ctx.font = `bold ${settings.cardConfig.nameSize}px Tajawal`;
    ctx.fillStyle = settings.cardConfig.nameColor;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("اسم الضيف المميز", settings.cardConfig.nameX, settings.cardConfig.nameY);
    ctx.restore();
  }

  ctx.save();
  
  const qrFg = settings.cardConfig.qrFgColor || "#000000";
  const qrBgType = settings.cardConfig.qrBgType || "white";
  const qrBgColor = settings.cardConfig.qrBgColor || "#ffffff";

  if (qrBgType === 'white') {
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(settings.cardConfig.qrX, settings.cardConfig.qrY, settings.cardConfig.qrSize, settings.cardConfig.qrSize);
  } else if (qrBgType === 'custom') {
    ctx.fillStyle = qrBgColor;
    ctx.fillRect(settings.cardConfig.qrX, settings.cardConfig.qrY, settings.cardConfig.qrSize, settings.cardConfig.qrSize);
  }

  if (qrBgType !== 'transparent') {
    ctx.lineWidth = 1;
    ctx.strokeStyle = qrFg;
    ctx.strokeRect(settings.cardConfig.qrX, settings.cardConfig.qrY, settings.cardConfig.qrSize, settings.cardConfig.qrSize);
  }
  
  ctx.fillStyle = qrFg;
  ctx.fillRect(settings.cardConfig.qrX + 10, settings.cardConfig.qrY + 10, 40, 40);
  
  if (qrBgType === 'transparent') {
    ctx.clearRect(settings.cardConfig.qrX + 20, settings.cardConfig.qrY + 20, 20, 20);
  } else {
    ctx.fillStyle = qrBgType === 'white' ? "#ffffff" : qrBgColor;
    ctx.fillRect(settings.cardConfig.qrX + 20, settings.cardConfig.qrY + 20, 20, 20);
  }
  ctx.fillStyle = qrFg;
  ctx.fillRect(settings.cardConfig.qrX + 25, settings.cardConfig.qrY + 25, 10, 10);
  
  const qrRightX = settings.cardConfig.qrX + settings.cardConfig.qrSize;
  ctx.fillRect(qrRightX - 50, settings.cardConfig.qrY + 10, 40, 40);
  if (qrBgType === 'transparent') {
    ctx.clearRect(qrRightX - 40, settings.cardConfig.qrY + 20, 20, 20);
  } else {
    ctx.fillStyle = qrBgType === 'white' ? "#ffffff" : qrBgColor;
    ctx.fillRect(qrRightX - 40, settings.cardConfig.qrY + 20, 20, 20);
  }
  ctx.fillStyle = qrFg;
  ctx.fillRect(qrRightX - 35, settings.cardConfig.qrY + 25, 10, 10);

  const qrBottomY = settings.cardConfig.qrY + settings.cardConfig.qrSize;
  ctx.fillRect(settings.cardConfig.qrX + 10, qrBottomY - 50, 40, 40);
  if (qrBgType === 'transparent') {
    ctx.clearRect(settings.cardConfig.qrX + 20, qrBottomY - 40, 20, 20);
  } else {
    ctx.fillStyle = qrBgType === 'white' ? "#ffffff" : qrBgColor;
    ctx.fillRect(settings.cardConfig.qrX + 20, qrBottomY - 40, 20, 20);
  }
  ctx.fillStyle = qrFg;
  ctx.fillRect(settings.cardConfig.qrX + 25, qrBottomY - 35, 10, 10);
  
  ctx.fillStyle = qrFg;
  ctx.fillRect(settings.cardConfig.qrX + 60, settings.cardConfig.qrY + 60, 20, 20);
  ctx.fillRect(settings.cardConfig.qrX + 90, settings.cardConfig.qrY + 70, 15, 30);
  ctx.fillRect(settings.cardConfig.qrX + 70, settings.cardConfig.qrY + 100, 30, 15);
  ctx.fillRect(settings.cardConfig.qrX + 110, settings.cardConfig.qrY + 110, 20, 20);
  
  ctx.restore();
}

async function saveCardConfiguration() {
  if (!currentEventId) return;
  try {
    const res = await fetch(`${API_BASE}/api/settings`, {
      method: 'POST',
      headers: getAuthHeaders(),
      body: JSON.stringify({ eventId: currentEventId, cardConfig: settings.cardConfig })
    });
    const data = await res.json();
    if (handleApiError(res, data)) return;

    if (res.ok) {
      alert("تم حفظ إعدادات بطاقة الدعوة بنجاح!");
      await fetchSettings();
    }
  } catch (err) {
    console.error("Error saving card configuration:", err);
  }
}

// ---------------- INDIVIDUAL / BULK CARD GENERATION ----------------

function generateCardCanvas(guestName, guestId) {
  return new Promise((resolve) => {
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');

    if (!templateImage) {
      resolve(null);
      return;
    }

    const width = templateImage.width;
    const height = templateImage.height;
    canvas.width = width;
    canvas.height = height;

    ctx.drawImage(templateImage, 0, 0, width, height);

    const scale = width / 600;

    if (settings.cardConfig.showName !== false) {
      ctx.save();
      const scaledSize = Math.round(settings.cardConfig.nameSize * scale);
      ctx.font = `bold ${scaledSize}px Tajawal`;
      ctx.fillStyle = settings.cardConfig.nameColor;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(guestName, settings.cardConfig.nameX * scale, settings.cardConfig.nameY * scale);
      ctx.restore();
    }

    const qrContainer = document.getElementById('hidden-qr-container');
    qrContainer.innerHTML = '';
    
    const origin = window.location.protocol.startsWith('http') ? window.location.origin : 'http://localhost:3000';
    const rsvpLink = `${origin}/rsvp.html?id=${guestId}`;
    
    const qrFg = settings.cardConfig.qrFgColor || "#000000";
    const qrBgType = settings.cardConfig.qrBgType || "white";
    const qrBgColor = settings.cardConfig.qrBgColor || "#ffffff";
    
    let qrLightColor = "#ffffff";
    if (qrBgType === 'transparent') {
      qrLightColor = "rgba(0,0,0,0)";
    } else if (qrBgType === 'custom') {
      qrLightColor = qrBgColor;
    }

    new QRCode(qrContainer, {
      text: rsvpLink,
      width: 256,
      height: 256,
      colorDark: qrFg,
      colorLight: qrLightColor,
      correctLevel: QRCode.CorrectLevel.H
    });

    setTimeout(() => {
      const qrImg = qrContainer.querySelector('img');
      if (qrImg) {
        ctx.save();
        
        const scaledQRX = settings.cardConfig.qrX * scale;
        const scaledQRY = settings.cardConfig.qrY * scale;
        const scaledQRSize = settings.cardConfig.qrSize * scale;

        if (qrBgType !== 'transparent') {
          ctx.fillStyle = qrLightColor;
          ctx.fillRect(scaledQRX, scaledQRY, scaledQRSize, scaledQRSize);
        }

        ctx.drawImage(qrImg, scaledQRX, scaledQRY, scaledQRSize, scaledQRSize);
        ctx.restore();
      }
      resolve(canvas);
    }, 120);
  });
}

async function downloadSingleCard(guestId, guestName) {
  if (!templateImage) {
    alert("الرجاء رفع وتصميم قالب بطاقة دعوة أولاً");
    return;
  }
  const canvas = await generateCardCanvas(guestName, guestId);
  if (!canvas) return;

  const dataUrl = canvas.toDataURL('image/png');
  const a = document.createElement('a');
  a.href = dataUrl;
  a.download = `بطاقة_${guestName}.png`;
  a.click();
}

let currentBulkExportType = 'card';

function openBulkDownloadModal(type) {
  if (guests.length === 0) {
    alert("لا يوجد مدعوون لتحميل بطاقاتهم");
    return;
  }
  currentBulkExportType = type || 'card';

  const titleEl = document.getElementById('bulk-modal-title');
  const descEl = document.getElementById('bulk-modal-desc');

  if (currentBulkExportType === 'qr_only') {
    titleEl.textContent = "تحميل رموز الباركود المجمعة (ZIP)";
    descEl.textContent = "اختر صيغة الملفات لتوليد رموز الباركود لكافة الضيوف وتحميلها دفعة واحدة في ملف مضغوط (ZIP).";
  } else {
    titleEl.textContent = "تحميل بطاقات الدعوة المجمعة (ZIP)";
    descEl.textContent = "اختر صيغة الملفات لتوليد بطاقات الدعوة لكافة الضيوف وتحميلها دفعة واحدة في ملف مضغوط (ZIP).";
  }

  document.getElementById('bulk-download-modal').classList.add('active');
  document.getElementById('bulk-progress-wrapper').classList.add('hidden');
  document.getElementById('btn-start-bulk-download').classList.remove('hidden');
}

function closeBulkDownloadModal() {
  document.getElementById('bulk-download-modal').classList.remove('active');
}

async function startBulkExport() {
  const exportType = currentBulkExportType;
  const format = document.querySelector('input[name="export-format"]:checked').value;
  const progressWrapper = document.getElementById('bulk-progress-wrapper');
  const progressBar = document.getElementById('bulk-progress-bar');
  const progressText = document.getElementById('bulk-progress-text');
  const startBtn = document.getElementById('btn-start-bulk-download');

  // If exporting card template, verify template exists
  if (exportType === 'card' && !templateImage) {
    alert("الرجاء رفع وتصميم قالب بطاقة دعوة أولاً");
    return;
  }

  progressWrapper.classList.remove('hidden');
  startBtn.classList.add('hidden');

  const zip = new JSZip();
  const total = guests.length;

  for (let i = 0; i < total; i++) {
    const guest = guests[i];
    progressText.textContent = `جاري التوليد (${i + 1}/${total}): ${guest.name}...`;
    const percent = Math.round(((i + 1) / total) * 100);
    progressBar.style.width = `${percent}%`;

    if (exportType === 'qr_only') {
      const qrCanvas = await generateQrOnlyCanvas(guest.id);
      if (qrCanvas) {
        if (format === 'image') {
          const base64Data = qrCanvas.toDataURL('image/png').split(',')[1];
          zip.file(`باركود_${guest.name}.png`, base64Data, { base64: true });
        } else {
          const { jsPDF } = window.jspdf;
          const pdf = new jsPDF({
            orientation: 'portrait',
            unit: 'px',
            format: [512, 512]
          });
          const imgData = qrCanvas.toDataURL('image/jpeg', 0.9);
          pdf.addImage(imgData, 'JPEG', 0, 0, 512, 512);
          const pdfBlob = pdf.output('blob');
          zip.file(`باركود_${guest.name}.pdf`, pdfBlob);
        }
      }
    } else {
      const canvas = await generateCardCanvas(guest.name, guest.id);
      if (!canvas) continue;

      if (format === 'image') {
        const base64Data = canvas.toDataURL('image/png').split(',')[1];
        zip.file(`بطاقة_${guest.name}.png`, base64Data, { base64: true });
      } else {
        const { jsPDF } = window.jspdf;
        const pdf = new jsPDF({
          orientation: canvas.width > canvas.height ? 'landscape' : 'portrait',
          unit: 'px',
          format: [canvas.width, canvas.height]
        });
        
        const imgData = canvas.toDataURL('image/jpeg', 0.9);
        pdf.addImage(imgData, 'JPEG', 0, 0, canvas.width, canvas.height);
        
        const pdfBlob = pdf.output('blob');
        zip.file(`بطاقة_${guest.name}.pdf`, pdfBlob);
      }
    }
  }

  progressText.textContent = 'جاري ضغط وحزم الملفات... الرجاء الانتظار';
  
  zip.generateAsync({ type: 'blob' }).then(content => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(content);
    a.download = exportType === 'qr_only' ? `باركودات_ضيوفي_${settings.eventName}.zip` : `بطاقات_ضيوفي_${settings.eventName}.zip`;
    a.click();
    closeBulkDownloadModal();
  });
}

// ---------------- QR CAMERA SCANNING & ENTRY ----------------

function listCameras() {
  const cameraSelect = document.getElementById('camera-select');
  cameraSelect.innerHTML = '<option value="">يتم البحث عن الكاميرات...</option>';

  Html5Qrcode.getCameras().then(devices => {
    cameraSelect.innerHTML = '';
    if (devices && devices.length) {
      devices.forEach(device => {
        const option = document.createElement('option');
        option.value = device.id;
        option.textContent = device.label || `كاميرا ${cameraSelect.length + 1}`;
        cameraSelect.appendChild(option);
      });
      startScanner();
    } else {
      cameraSelect.innerHTML = '<option value="">لم يتم العثور على كاميرات</option>';
    }
  }).catch(err => {
    console.error("Error listing cameras", err);
    cameraSelect.innerHTML = '<option value="">تعذر الوصول للكاميرا (تحقق من الصلاحيات)</option>';
  });
}

function startScanner() {
  const cameraId = document.getElementById('camera-select').value;
  if (!cameraId) return;

  stopScanner().then(() => {
    qrScanner = new Html5Qrcode("qr-reader");
    qrScanner.start(
      cameraId,
      {
        fps: 10,
        qrbox: { width: 250, height: 250 }
      },
      (decodedText) => {
        handleScannedCode(decodedText);
      },
      () => {}
    ).catch(err => {
      console.error("Error starting QR scanner", err);
    });
  });
}

function stopScanner() {
  if (qrScanner && qrScanner.isScanning) {
    return qrScanner.stop().then(() => {
      qrScanner = null;
    });
  }
  return Promise.resolve();
}

async function handleScannedCode(text) {
  let guestId = text.trim();
  try {
    if (text.includes('?id=')) {
      const url = new URL(text);
      guestId = url.searchParams.get('id').toUpperCase();
    }
  } catch (e) {}
  processCheckIn(guestId);
}

async function manualCheckin(e) {
  e.preventDefault();
  const input = document.getElementById('manual-guest-id');
  const guestId = input.value.trim().toUpperCase();
  if (!guestId) return;

  processCheckIn(guestId);
  input.value = '';
}

async function processCheckIn(guestId) {
  const display = document.getElementById('scan-result-display');
  display.className = 'scan-result-box';

  try {
    const res = await fetch(`${API_BASE}/api/guests/${guestId}`);
    if (!res.ok) {
      display.classList.add('error');
      display.innerHTML = `
        <div class="status-icon-circle">
          <i data-lucide="x"></i>
        </div>
        <h3 class="status-title">رمز غير مسجل!</h3>
        <p class="status-message">الرمز الباركود (${guestId}) الذي تم مسحه غير معرف في قائمة المدعوين.</p>
      `;
      lucide.createIcons();
      playAudioAlert(false);
      return;
    }

    const { guest } = await res.json();

    const updateRes = await fetch(`${API_BASE}/api/guests/checkin/${guestId}`, {
      method: 'PUT',
      headers: getAuthHeaders(),
      body: JSON.stringify({ checked_in: true })
    });

    const data = await updateRes.json();

    if (!updateRes.ok) {
      playAudioAlert(false);
      display.classList.add('error');
      display.innerHTML = `
        <div class="status-icon-circle">
          <i data-lucide="x"></i>
        </div>
        <h3 class="status-title">فشل تسجيل الحضور!</h3>
        <p class="status-message">${escapeHtml(data.error || "تعذر تسجيل الدخول")}</p>
      `;
      lucide.createIcons();
      return;
    }

    if (updateRes.ok) {
      playAudioAlert(true);
      await fetchGuests();

      display.classList.add('success');
      display.innerHTML = `
        <div class="status-icon-circle">
          <i data-lucide="check"></i>
        </div>
        <h3 class="status-title">تم تسجيل الدخول بنجاح</h3>
        <h2 style="color: var(--primary); margin: 0.5rem 0;">${escapeHtml(guest.name)}</h2>
        <p class="status-message">
          الرمز: ${guest.id} <br>
          حالة التأكيد الأصلية: ${guest.status === 'attending' ? 'سأحضر ✅' : guest.status === 'non-attending' ? 'لن أحضر ❌' : 'بانتظار الرد ⏳'}
        </p>
      `;
      lucide.createIcons();
    }
  } catch (err) {
    console.error("Error processing check-in:", err);
    display.classList.add('error');
    display.innerHTML = `
      <div class="status-icon-circle">
        <i data-lucide="alert-triangle"></i>
      </div>
      <h3 class="status-title">حدث خطأ أثناء الفحص</h3>
      <p class="status-message">يرجى التحقق من اتصال الخادم وحاول مرة أخرى.</p>
    `;
    lucide.createIcons();
  }
}

function playAudioAlert(isSuccess) {
  try {
    const context = new (window.AudioContext || window.webkitAudioContext)();
    const osc = context.createOscillator();
    const gain = context.createGain();
    
    osc.connect(gain);
    gain.connect(context.destination);
    
    if (isSuccess) {
      osc.frequency.setValueAtTime(880, context.currentTime);
      gain.gain.setValueAtTime(0.1, context.currentTime);
      osc.start();
      osc.stop(context.currentTime + 0.15);
    } else {
      osc.frequency.setValueAtTime(220, context.currentTime);
      gain.gain.setValueAtTime(0.15, context.currentTime);
      osc.start();
      osc.stop(context.currentTime + 0.35);
    }
  } catch (e) {}
}

// ---------------- SETTINGS ----------------

async function saveSettings(e) {
  e.preventDefault();
  if (!currentEventId) return;

  const eventName = document.getElementById('settings-event-name').value.trim();
  const whatsappTemplate = document.getElementById('settings-whatsapp-template').value.trim();
  const locationUrl = document.getElementById('settings-location-url').value.trim();
  const deadlineInput = document.getElementById('settings-rsvp-deadline').value;
  const rsvpDeadline = deadlineInput ? new Date(deadlineInput).toISOString() : "";
  const attendingMessage = document.getElementById('settings-attending-msg').value.trim();
  const nonAttendingMessage = document.getElementById('settings-non-attending-msg').value.trim();
  const showDeadline = document.getElementById('settings-show-deadline').checked;
  const deadlineCalendarType = document.getElementById('settings-deadline-calendar').value;
  const deadlineLabel = document.getElementById('settings-deadline-label').value.trim();
  const defaultAllowedScans = parseInt(document.getElementById('settings-default-scans').value) || 1;
  const scansExceededMessage = document.getElementById('settings-scans-exceeded-msg').value.trim();

  try {
    const res = await fetch(`${API_BASE}/api/settings`, {
      method: 'POST',
      headers: getAuthHeaders(),
      body: JSON.stringify({ 
        eventId: currentEventId, 
        eventName, 
        whatsappTemplate, 
        locationUrl, 
        rsvpDeadline, 
        showDeadline,
        deadlineCalendarType,
        deadlineLabel,
        defaultAllowedScans,
        scansExceededMessage,
        attendingMessage, 
        nonAttendingMessage 
      })
    });
    
    const data = await res.json();
    if (handleApiError(res, data)) return;

    if (res.ok) {
      alert("تم حفظ الإعدادات وقالب الرسالة بنجاح!");
      await fetchSettings();
      await fetchGuests();
    }
  } catch (err) {
    console.error("Error saving settings:", err);
  }
}

// ---------------- EXPORT DATA ----------------

function exportGuestsCSV() {
  if (guests.length === 0) {
    alert("لا توجد بيانات لتصديرها.");
    return;
  }

  let csvContent = "\uFEFF";
  csvContent += "الرمز,اسم الضيف,رقم الهاتف,حالة الحضور,الدخول الفعلي,وقت التحديث\n";

  guests.forEach(g => {
    const statusText = g.status === 'attending' ? 'سأحضر' : g.status === 'non-attending' ? 'معتذر' : 'قيد الانتظار';
    const checkinText = g.checked_in ? 'نعم' : 'لا';
    csvContent += `"${g.id}","${g.name}","${g.phone}","${statusText}","${checkinText}","${g.updated_at}"\n`;
  });

  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `قائمة_مدعوين_ضيوفي_${settings.eventName.replace(/\s+/g, '_')}.csv`;
  a.click();
}


// ---------------- ADMIN PANEL CONTROL FUNCTIONS ----------------

async function fetchAdminStats() {
  try {
    const res = await fetch(`${API_BASE}/api/admin/stats`, {
      headers: getAuthHeaders()
    });
    const data = await res.json();
    
    if (handleApiError(res, data)) return;

    document.getElementById('admin-stat-total-users').textContent = data.totalUsers;
    document.getElementById('admin-stat-active-users').textContent = data.activeUsers;
    document.getElementById('admin-stat-expired-users').textContent = data.expiredUsers;
    document.getElementById('admin-stat-soon-users').textContent = data.expiringSoonUsers;

  } catch (err) {
    console.error("Error fetching admin stats:", err);
  }
}

async function fetchAdminUsers() {
  try {
    const res = await fetch(`${API_BASE}/api/admin/users`, {
      headers: getAuthHeaders()
    });
    const data = await res.json();
    
    if (handleApiError(res, data)) return;

    adminUsers = data;
    renderAdminUsersTable();
  } catch (err) {
    console.error("Error fetching admin users:", err);
  }
}

function renderAdminUsersTable() {
  const tbody = document.getElementById('admin-users-table-body');
  tbody.innerHTML = '';

  document.getElementById('admin-users-count').textContent = `عرض ${adminUsers.length} حساب مسجل`;

  if (adminUsers.length === 0) {
    tbody.innerHTML = '<tr><td colspan="7" style="text-align:center">لا يوجد مستخدمين مسجلين بالنظام.</td></tr>';
    return;
  }

  const now = new Date();

  adminUsers.forEach(user => {
    const startStr = new Date(user.subscriptionStart).toLocaleDateString('ar-SA');
    const end = new Date(user.subscriptionEnd);
    const endStr = end.toLocaleDateString('ar-SA');
    const lastLoginStr = user.lastLogin ? new Date(user.lastLogin).toLocaleString('ar-SA') : 'لم يسجل دخول';
    
    const isExpired = end < now;
    
    let statusBadge = '';
    if (user.status === 'inactive') {
      statusBadge = '<span class="badge badge-non-attending">موقوف ❌</span>';
    } else if (isExpired) {
      statusBadge = '<span class="badge badge-non-attending">منتهي ⏳</span>';
    } else {
      statusBadge = '<span class="badge badge-attending">نشط ✅</span>';
    }

    const tr = document.createElement('tr');
    tr.innerHTML = `
      <td>
        <div style="font-weight: 700;">${escapeHtml(user.name)}</div>
        <div style="font-size: 0.75rem; color: var(--text-muted)">نوع الحساب: ${user.role === 'admin' ? 'مدير 🛡️' : 'عميل 👤'}</div>
      </td>
      <td><code>${escapeHtml(user.username)}</code></td>
      <td>${startStr}</td>
      <td style="${isExpired ? 'color: var(--danger); font-weight:700' : ''}">${endStr}</td>
      <td>
        <div style="font-weight: 700; color: var(--primary);">${user.guestsCount || 0} / ${user.maxQrCodes}</div>
      </td>
      <td style="font-size:0.85rem">${lastLoginStr}</td>
      <td>${statusBadge}</td>
      <td>
        <div class="table-actions-cell">
          <button class="action-icon-btn download-btn" onclick="openEditUserModal('${user.id}')" title="تعديل الحساب">
            <i data-lucide="edit"></i>
          </button>
          <button class="action-icon-btn ${user.status === 'active' ? 'delete-btn' : 'whatsapp-btn'}" onclick="toggleUserStatus('${user.id}', '${user.status}')" title="${user.status === 'active' ? 'إيقاف الحساب' : 'تنشيط الحساب'}">
            <i data-lucide="${user.status === 'active' ? 'user-x' : 'user-check'}"></i>
          </button>
          <button class="action-icon-btn whatsapp-btn" onclick="quickExtendUser('${user.id}')" title="تمديد شهر">
            <i data-lucide="calendar-plus"></i>
          </button>
          <button class="action-icon-btn delete-btn" onclick="deleteUser('${user.id}', '${escapeQuote(user.name)}')" title="حذف الحساب نهائياً">
            <i data-lucide="trash-2"></i>
          </button>
        </div>
      </td>
    `;
    tbody.appendChild(tr);
  });

  lucide.createIcons();
}

function openCreateUserModal() {
  document.getElementById('user-modal-title').textContent = 'إنشاء مستخدم جديد';
  document.getElementById('form-user-id').value = '';
  document.getElementById('user-form').reset();
  
  const today = new Date().toISOString().split('T')[0];
  document.getElementById('form-user-sub-start').value = today;
  
  const nextMonth = new Date();
  nextMonth.setMonth(nextMonth.getMonth() + 1);
  document.getElementById('form-user-sub-end').value = nextMonth.toISOString().split('T')[0];
  
  document.getElementById('form-user-password').placeholder = "أدخل كلمة مرور الحساب";
  document.getElementById('form-user-password').required = true;
  document.getElementById('form-user-username').disabled = false;
  document.getElementById('form-user-limit').value = 100;
  
  document.getElementById('form-user-allow-delete').checked = true;
  document.getElementById('form-user-allow-edit').checked = true;

  document.getElementById('user-modal').classList.add('active');
}

function openEditUserModal(userId) {
  const user = adminUsers.find(u => u.id === userId);
  if (!user) return;

  document.getElementById('user-modal-title').textContent = `تعديل الحساب: ${user.name}`;
  document.getElementById('form-user-id').value = user.id;
  
  document.getElementById('form-user-name').value = user.name;
  document.getElementById('form-user-username').value = user.username;
  document.getElementById('form-user-password').value = user.password;
  document.getElementById('form-user-password').placeholder = "اتركها كما هي لعدم التغيير";
  document.getElementById('form-user-password').required = false;

  if (user.id === 'ADMIN_ROOT') {
    document.getElementById('form-user-username').disabled = true;
  } else {
    document.getElementById('form-user-username').disabled = false;
  }

  document.getElementById('form-user-email').value = user.email || '';
  document.getElementById('form-user-phone').value = user.phone || '';
  document.getElementById('form-user-telegram').value = user.telegram || '';
  
  document.getElementById('form-user-sub-start').value = user.subscriptionStart.split('T')[0];
  document.getElementById('form-user-sub-end').value = user.subscriptionEnd.split('T')[0];
  document.getElementById('form-user-status').value = user.status;
  document.getElementById('form-user-limit').value = user.maxQrCodes || 100;
  document.getElementById('form-user-notes').value = user.notes || '';
  document.getElementById('form-user-duration-select').value = '';
  
  document.getElementById('form-user-allow-delete').checked = user.allowDeleteGuests !== false;
  document.getElementById('form-user-allow-edit').checked = user.allowEditGuests !== false;

  document.getElementById('user-modal').classList.add('active');
}

function closeUserModal() {
  document.getElementById('user-modal').classList.remove('active');
}

function adjustSubEndDate(duration) {
  if (!duration) return;
  
  const startInput = document.getElementById('form-user-sub-start').value;
  const startDate = startInput ? new Date(startInput) : new Date();
  
  if (duration === '1w') {
    startDate.setDate(startDate.getDate() + 7);
  } else if (duration === '1m') {
    startDate.setMonth(startDate.getMonth() + 1);
  } else if (duration === '3m') {
    startDate.setMonth(startDate.getMonth() + 3);
  } else if (duration === '6m') {
    startDate.setMonth(startDate.getMonth() + 6);
  } else if (duration === '1y') {
    startDate.setFullYear(startDate.getFullYear() + 1);
  }

  document.getElementById('form-user-sub-end').value = startDate.toISOString().split('T')[0];
}

async function saveUser(e) {
  e.preventDefault();
  
  const userId = document.getElementById('form-user-id').value;
  
  const userData = {
    name: document.getElementById('form-user-name').value.trim(),
    username: document.getElementById('form-user-username').value.trim(),
    password: document.getElementById('form-user-password').value,
    email: document.getElementById('form-user-email').value,
    phone: document.getElementById('form-user-phone').value,
    telegram: document.getElementById('form-user-telegram').value,
    subscriptionStart: new Date(document.getElementById('form-user-sub-start').value).toISOString(),
    subscriptionEnd: new Date(document.getElementById('form-user-sub-end').value).toISOString(),
    status: document.getElementById('form-user-status').value,
    maxQrCodes: parseInt(document.getElementById('form-user-limit').value),
    notes: document.getElementById('form-user-notes').value,
    allowDeleteGuests: document.getElementById('form-user-allow-delete').checked,
    allowEditGuests: document.getElementById('form-user-allow-edit').checked
  };

  const isEdit = userId !== '';
  const url = isEdit ? `/api/admin/users/${userId}` : '/api/admin/users';
  const method = isEdit ? 'PUT' : 'POST';

  try {
    const res = await fetch(`${API_BASE}${url}`, {
      method: method,
      headers: getAuthHeaders(),
      body: JSON.stringify(userData)
    });

    const data = await res.json();
    if (handleApiError(res, data)) return;

    if (res.ok) {
      alert(isEdit ? "تم تحديث بيانات المستخدم بنجاح!" : "تم إنشاء حساب المستخدم وتفعيل اشتراكه!");
      closeUserModal();
      await fetchAdminStats();
      await fetchAdminUsers();
    } else {
      alert("خطأ: " + data.error);
    }
  } catch (err) {
    console.error("Error saving user:", err);
  }
}

async function toggleUserStatus(userId, currentStatus) {
  const newStatus = currentStatus === 'active' ? 'inactive' : 'active';
  if (!confirm(`هل أنت متأكد من ${newStatus === 'inactive' ? 'إيقاف وتعطيل' : 'تنشيط وإعادة تفعيل'} هذا الحساب؟`)) return;

  try {
    const res = await fetch(`${API_BASE}/api/admin/users/${userId}`, {
      method: 'PUT',
      headers: getAuthHeaders(),
      body: JSON.stringify({ status: newStatus })
    });

    const data = await res.json();
    if (handleApiError(res, data)) return;

    if (res.ok) {
      await fetchAdminStats();
      await fetchAdminUsers();
    }
  } catch (err) {
    console.error("Error toggling user status:", err);
  }
}

async function quickExtendUser(userId) {
  const user = adminUsers.find(u => u.id === userId);
  if (!user) return;

  const currentEnd = new Date(user.subscriptionEnd);
  const baseExtend = currentEnd < new Date() ? new Date() : currentEnd;
  baseExtend.setMonth(baseExtend.getMonth() + 1);

  if (!confirm(`هل أنت متأكد من تمديد اشتراك المدعو "${user.name}" لمدة شهر إضافي حتى تاريخ ${baseExtend.toLocaleDateString('ar-SA')}؟`)) return;

  try {
    const res = await fetch(`${API_BASE}/api/admin/users/${userId}`, {
      method: 'PUT',
      headers: getAuthHeaders(),
      body: JSON.stringify({ subscriptionEnd: baseExtend.toISOString() })
    });

    const data = await res.json();
    if (handleApiError(res, data)) return;

    if (res.ok) {
      alert(`تم تمديد اشتراك ${user.name} بنجاح!`);
      await fetchAdminStats();
      await fetchAdminUsers();
    }
  } catch (err) {
    console.error("Error extending user subscription:", err);
  }
}

async function deleteUser(userId, userName) {
  if (!confirm(`تحذير هام جداً:\nهل أنت متأكد من حذف الحساب "${userName}" نهائياً من النظام؟\nسيتم مسح كافة بطاقاته، إعداداته، ومدعويه بالكامل ولا يمكن التراجع!`)) return;

  try {
    const res = await fetch(`${API_BASE}/api/admin/users/${userId}`, {
      method: 'DELETE',
      headers: getAuthHeaders()
    });

    const data = await res.json();
    if (handleApiError(res, data)) return;

    if (res.ok) {
      alert("تم إزالة الحساب وبياناته بنجاح.");
      await fetchAdminStats();
      await fetchAdminUsers();
    }
  } catch (err) {
    console.error("Error deleting user:", err);
  }
}

async function generateNumberedGuests(e) {
  e.preventDefault();
  if (!currentEventId) {
    alert("يرجى اختيار أو إنشاء مناسبة أولاً");
    return;
  }

  const countInput = document.getElementById('generate-numbered-count');
  const countToGenerate = parseInt(countInput.value);
  const scansInput = document.getElementById('generate-numbered-scans');
  const allowedScans = scansInput.value ? parseInt(scansInput.value) : undefined;

  if (!countToGenerate || countToGenerate < 1) return;

  try {
    // 1. Verify limit first
    const usageRes = await fetch(`${API_BASE}/api/users/usage`, {
      headers: getAuthHeaders()
    });
    const usageData = await usageRes.json();
    if (handleApiError(usageRes, usageData)) return;

    const remaining = usageData.max - usageData.used;
    if (countToGenerate > remaining) {
      alert(`العدد المطلوب (${countToGenerate}) يتجاوز السعة المتبقية في حسابك (المتبقي المتاح: ${remaining > 0 ? remaining : 0} باركود). يرجى التواصل مع الإدارة لزيادة السعة.`);
      return;
    }

    // 2. Determine starting number
    let lastNum = 0;
    guests.forEach(g => {
      const parsed = parseInt(g.name);
      if (!isNaN(parsed) && parsed.toString() === g.name.trim()) {
        if (parsed > lastNum) {
          lastNum = parsed;
        }
      }
    });

    const startNum = lastNum + 1;
    const names = [];
    for (let i = 0; i < countToGenerate; i++) {
      names.push({ name: (startNum + i).toString(), phone: "", allowedScans });
    }

    // 3. Post to bulk API
    const btn = e.target.querySelector('button[type="submit"]');
    const originalText = btn.innerHTML;
    btn.disabled = true;
    btn.innerHTML = '<span class="spinner" style="width:16px; height:16px; border-width:2px; display:inline-block;"></span> جاري التوليد...';

    const res = await fetch(`${API_BASE}/api/guests/bulk`, {
      method: 'POST',
      headers: getAuthHeaders(),
      body: JSON.stringify({ names, eventId: currentEventId })
    });

    const data = await res.json();
    if (handleApiError(res, data)) return;

    if (res.ok) {
      countInput.value = '';
      scansInput.value = '';
      await fetchGuests();
      await fetchUsage();
      alert(`تم توليد ${countToGenerate} بطاقة رقمية بنجاح! يبدأ التسلسل من الرقم ${startNum} إلى ${startNum + countToGenerate - 1}.`);
    } else {
      alert("عذراً: " + data.error);
    }
  } catch (err) {
    console.error("Error generating numbered guests:", err);
  } finally {
    const btn = e.target.querySelector('button[type="submit"]');
    btn.disabled = false;
    btn.innerHTML = '<i data-lucide="binary"></i> توليد بطاقات مرقمة';
    lucide.createIcons();
  }
}

// ---------------- UTILS ----------------

function escapeHtml(str) {
  if (!str) return '';
  return str.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#039;");
}

function escapeQuote(str) {
  if (!str) return '';
  return str.replace(/'/g, "\\'").replace(/"/g, '&quot;');
}

function toggleExportType(val) {
  const formatWrapper = document.getElementById('export-format-wrapper');
  formatWrapper.classList.remove('hidden');
}

function generateQrOnlyCanvas(guestId) {
  return new Promise((resolve) => {
    const qrContainer = document.getElementById('hidden-qr-container');
    qrContainer.innerHTML = '';
    const qrFg = settings.cardConfig.qrFgColor || "#000000";
    const qrBgType = settings.cardConfig.qrBgType || "white";
    const qrBgColor = settings.cardConfig.qrBgColor || "#ffffff";
    let qrLightColor = "#ffffff";
    if (qrBgType === 'transparent') {
      qrLightColor = "rgba(0,0,0,0)";
    } else if (qrBgType === 'custom') {
      qrLightColor = qrBgColor;
    }

    const origin = window.location.protocol.startsWith('http') ? window.location.origin : 'http://localhost:3000';
    const rsvpLink = `${origin}/rsvp.html?id=${guestId}`;

    new QRCode(qrContainer, {
      text: rsvpLink,
      width: 512,
      height: 512,
      colorDark: qrFg,
      colorLight: qrLightColor,
      correctLevel: QRCode.CorrectLevel.H
    });

    setTimeout(() => {
      const qrCanvas = qrContainer.querySelector('canvas');
      resolve(qrCanvas);
    }, 120);
  });
}

function downloadSingleQrOnly(guestId, guestName) {
  const qrContainer = document.getElementById('hidden-qr-container');
  qrContainer.innerHTML = '';
  const qrFg = settings.cardConfig.qrFgColor || "#000000";
  const qrBgType = settings.cardConfig.qrBgType || "white";
  const qrBgColor = settings.cardConfig.qrBgColor || "#ffffff";
  let qrLightColor = "#ffffff";
  if (qrBgType === 'transparent') {
    qrLightColor = "rgba(0,0,0,0)";
  } else if (qrBgType === 'custom') {
    qrLightColor = qrBgColor;
  }

  const origin = window.location.protocol.startsWith('http') ? window.location.origin : 'http://localhost:3000';
  const rsvpLink = `${origin}/rsvp.html?id=${guestId}`;

  new QRCode(qrContainer, {
    text: rsvpLink,
    width: 512,
    height: 512,
    colorDark: qrFg,
    colorLight: qrLightColor,
    correctLevel: QRCode.CorrectLevel.H
  });

  setTimeout(() => {
    const qrCanvas = qrContainer.querySelector('canvas');
    if (qrCanvas) {
      const dataUrl = qrCanvas.toDataURL('image/png');
      const a = document.createElement('a');
      a.href = dataUrl;
      a.download = `باركود_${guestName}.png`;
      a.click();
    }
  }, 150);
}

function openEditGuestModal(guestId, name, phone, allowedScans) {
  document.getElementById('edit-guest-id').value = guestId;
  document.getElementById('edit-guest-name').value = name;
  document.getElementById('edit-guest-phone').value = phone;
  document.getElementById('edit-guest-scans').value = allowedScans || 1;
  document.getElementById('guest-edit-modal').classList.add('active');
}

function closeEditGuestModal() {
  document.getElementById('guest-edit-modal').classList.remove('active');
}

async function handleEditGuestSubmit(e) {
  e.preventDefault();
  const guestId = document.getElementById('edit-guest-id').value;
  const name = document.getElementById('edit-guest-name').value.trim();
  const phone = document.getElementById('edit-guest-phone').value.trim();
  const allowedScans = parseInt(document.getElementById('edit-guest-scans').value) || 1;

  if (!name) return;

  try {
    const res = await fetch(`${API_BASE}/api/guests/edit/${guestId}`, {
      method: 'PUT',
      headers: getAuthHeaders(),
      body: JSON.stringify({ name, phone, allowedScans })
    });

    const data = await res.json();
    if (handleApiError(res, data)) return;

    if (res.ok) {
      closeEditGuestModal();
      await fetchGuests();
    } else {
      alert("خطأ: " + data.error);
    }
  } catch (err) {
    console.error("Error editing guest details:", err);
  }
}

async function applyDefaultScansToAll() {
  if (!currentEventId) return;
  const scansVal = parseInt(document.getElementById('settings-default-scans').value);
  if (isNaN(scansVal) || scansVal < 1) {
    alert("يرجى إدخال عدد صحيح صالح أكبر من أو يساوي 1");
    return;
  }

  if (!confirm(`هل أنت متأكد من تطبيق سعة مسح الباركود (${scansVal} مسحات) على جميع الضيوف الحاليين؟`)) return;

  try {
    const res = await fetch(`${API_BASE}/api/settings/apply-scans-bulk`, {
      method: 'POST',
      headers: getAuthHeaders(),
      body: JSON.stringify({ eventId: currentEventId, allowedScans: scansVal })
    });
    const data = await res.json();
    if (handleApiError(res, data)) return;

    if (res.ok) {
      alert(data.message);
      await fetchGuests();
    } else {
      alert("خطأ: " + data.error);
    }
  } catch (err) {
    console.error("Error applying bulk scans:", err);
  }
}

function copyToClipboard(text) {
  navigator.clipboard.writeText(text).then(() => {
    alert("تم نسخ رابط الدعوة بنجاح! 📋");
  }).catch(err => {
    console.error("Failed to copy link: ", err);
  });
}

