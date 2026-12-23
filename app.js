import { initializeApp } from "https://www.gstatic.com/firebasejs/11.6.0/firebase-app.js";
import {
  getAuth,
  signInWithEmailAndPassword,
  signOut,
  onAuthStateChanged
} from "https://www.gstatic.com/firebasejs/11.6.0/firebase-auth.js";
import {
  getFirestore,
  collection,
  doc,
  addDoc,
  updateDoc,
  deleteDoc,
  onSnapshot,
  query,
  orderBy,
  limit,
  serverTimestamp
} from "https://www.gstatic.com/firebasejs/11.6.0/firebase-firestore.js";

const firebaseConfig = {
  apiKey: "AIzaSyBXvIA5DaNEBKWMfcTN38kxoFZtCY46WsA",
  authDomain: "prendaanos.firebaseapp.com",
  projectId: "prendaanos",
  storageBucket: "prendaanos.firebasestorage.app",
  messagingSenderId: "724328068606",
  appId: "1:724328068606:web:6ec536ce805f71f2b4bcaf"
};

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);

const DOMAIN = "prenda.local";
const TWINS = {
  gemeo1: "Sofia",
  gemeo2: "Miguel"
};
const RESPONSIBLES = {
  afonso: "Afonso",
  maraia: "Maraia",
  caramelo: "Caramelo"
};

const screens = {
  login: document.getElementById("screen-login"),
  select: document.getElementById("screen-select"),
  dashboard: document.getElementById("screen-dashboard")
};

const formLogin = document.getElementById("form-login");
const loginUser = document.getElementById("login-user");
const loginPass = document.getElementById("login-pass");
const loginError = document.getElementById("login-error");

const userGreeting = document.getElementById("user-greeting");
const logoutButtons = document.querySelectorAll(".js-logout");
const btnBack = document.getElementById("btn-back");
const btnExport = document.getElementById("btn-export");
const dashboardTitle = document.getElementById("dashboard-title");

const twinButtons = document.querySelectorAll("[data-twin]");
const summaryEls = {
  gemeo1: document.getElementById("summary-gemeo1"),
  gemeo2: document.getElementById("summary-gemeo2")
};

const statTotalPaid = document.getElementById("stat-total-paid");
const statTotalMissing = document.getElementById("stat-total-missing");
const holdersList = document.getElementById("holders-list");

const searchInput = document.getElementById("search-input");
const filterButtons = document.querySelectorAll(".filter-btn");

const formAdd = document.getElementById("form-add");
const addName = document.getElementById("add-name");
const addAmount = document.getElementById("add-amount");
const participantsList = document.getElementById("participants-list");
const historyList = document.getElementById("history-list");

const payModal = document.getElementById("pay-modal");
const payModalTitle = document.getElementById("pay-modal-title");
const payModalSubtitle = document.getElementById("pay-modal-subtitle");
const formPay = document.getElementById("form-pay");
const payMethod = document.getElementById("pay-method");
const payResponsible = document.getElementById("pay-responsible");
const cashChangeBox = document.getElementById("cash-change-box");
const payCashGiven = document.getElementById("pay-cash-given");
const payChangeInfo = document.getElementById("pay-change-info");
const payCancel = document.getElementById("pay-cancel");

let currentUserId = null;
let currentTwin = null;
let currentFilter = "all";
let currentSearch = "";
let rows = [];
let editingRowId = null;
let unsubDashboard = null;
let unsubLogs = null;
let unsubSummaries = [];

function showScreen(name) {
  Object.entries(screens).forEach(([key, el]) => {
    if (!el) return;
    el.classList.toggle("hidden", key !== name);
  });
}

function formatEur(value) {
  return new Intl.NumberFormat("pt-PT", {
    style: "currency",
    currency: "EUR"
  }).format(Number(value) || 0);
}

function roundCents(value) {
  return Math.round((Number(value) || 0) * 100) / 100;
}

function computeChange(amount, cashGivenRaw) {
  if (cashGivenRaw === "" || cashGivenRaw === null || cashGivenRaw === undefined) {
    return { cashGiven: null, changeDue: 0 };
  }
  const cashGiven = Number(cashGivenRaw);
  if (Number.isNaN(cashGiven) || cashGiven <= 0) {
    return { cashGiven: null, changeDue: 0 };
  }
  const changeDue = roundCents(Math.max(0, cashGiven - (Number(amount) || 0)));
  return { cashGiven: roundCents(cashGiven), changeDue };
}

function updateCashChangeUi(amount) {
  const isCash = payMethod?.value === "cash";
  cashChangeBox?.classList.toggle("hidden", !isCash);
  if (!isCash || !payChangeInfo) return;

  const { cashGiven, changeDue } = computeChange(amount, payCashGiven?.value);
  if (cashGiven === null) {
    payChangeInfo.textContent = "Opcional: preenche se entregou nota/valor maior.";
    cashChangeBox?.classList.remove("has-change");
    return;
  }

  if (changeDue > 0) {
    payChangeInfo.textContent = `Troco a devolver: ${formatEur(changeDue)}`;
    cashChangeBox?.classList.add("has-change");
  } else {
    payChangeInfo.textContent = "Valor certo (sem troco).";
    cashChangeBox?.classList.remove("has-change");
  }
}

function formatLogTime(ts) {
  if (!ts || typeof ts.toDate !== "function") return "agora mesmo";
  return new Intl.DateTimeFormat("pt-PT", {
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit"
  }).format(ts.toDate());
}

function snapshotRow(r) {
  if (!r) return null;
  return {
    name: r.name ?? "",
    amount: Number(r.amount) || 0,
    status: r.status ?? "pending",
    method: r.method ?? null,
    responsible: r.responsible ?? null,
    cashGiven: r.cashGiven ?? null,
    changeDue: Number(r.changeDue) || 0
  };
}

async function writeLog(twinId, action, participantName, before, after) {
  if (!twinId) return;
  await addDoc(collection(db, "twins", twinId, "logs"), {
    action,
    actor: currentUserId || "desconhecido",
    participantName: participantName || "",
    before: snapshotRow(before),
    after: snapshotRow(after),
    at: serverTimestamp()
  });
}

function describeLog(entry) {
  const actor = RESPONSIBLES[entry.actor] || entry.actor || "Alguém";
  const name = entry.participantName || "Participante";
  const when = formatLogTime(entry.at);
  const after = entry.after || {};
  const holder = after.responsible ? (RESPONSIBLES[after.responsible] || after.responsible) : "";
  const method = after.method === "cash" ? "Dinheiro" : "MBWay";
  const changeNote =
    after.method === "cash" && Number(after.changeDue) > 0
      ? ` · troco ${formatEur(after.changeDue)}`
      : "";

  switch (entry.action) {
    case "created":
      return `<strong>${actor}</strong> adicionou <strong>${name}</strong> (${formatEur(after.amount)}) · ${when}`;
    case "paid":
      return `<strong>${actor}</strong> marcou <strong>${name}</strong> como pago (${method}, com ${holder}${changeNote}) · ${when}`;
    case "edited":
      return `<strong>${actor}</strong> alterou pagamento de <strong>${name}</strong> (${method}, com ${holder}${changeNote}) · ${when}`;
    case "unpaid":
      return `<strong>${actor}</strong> desmarcou pagamento de <strong>${name}</strong> · ${when}`;
    case "party":
      return `<strong>${actor}</strong> marcou <strong>${name}</strong> como paga na festa · ${when}`;
    case "unparty":
      return `<strong>${actor}</strong> desmarcou paga na festa de <strong>${name}</strong> · ${when}`;
    case "deleted":
      return `<strong>${actor}</strong> removeu <strong>${name}</strong> · ${when}`;
    default:
      return `<strong>${actor}</strong> atualizou <strong>${name}</strong> · ${when}`;
  }
}

function clearDashboardSubscriptions() {
  if (unsubDashboard) {
    unsubDashboard();
    unsubDashboard = null;
  }
  if (unsubLogs) {
    unsubLogs();
    unsubLogs = null;
  }
}

function openPayModal(row, mode) {
  if (!payModal || !row) return;
  editingRowId = row.id;

  if (payModalTitle) {
    payModalTitle.textContent = mode === "edit" ? "Editar pagamento" : "Confirmar pagamento";
  }
  if (payModalSubtitle) {
    payModalSubtitle.textContent = `${row.name} — ${formatEur(row.amount)}`;
  }
  if (payMethod) {
    payMethod.value = row.method === "cash" ? "cash" : "mbway";
  }
  if (payResponsible) {
    const validKeys = Object.keys(RESPONSIBLES);
    const candidate = String(row.responsible || currentUserId || "").trim().toLowerCase();
    payResponsible.value = validKeys.includes(candidate) ? candidate : "afonso";
  }
  if (payCashGiven) {
    payCashGiven.value =
      row.method === "cash" && row.cashGiven !== null && row.cashGiven !== undefined
        ? String(row.cashGiven)
        : "";
  }

  updateCashChangeUi(row.amount);
  payModal.classList.remove("hidden");
}

function closePayModal() {
  editingRowId = null;
  payModal?.classList.add("hidden");
}

function subscribeSummaries() {
  unsubSummaries.forEach((fn) => fn());
  unsubSummaries = [];

  Object.keys(TWINS).forEach((twinId) => {
    const ref = collection(db, "twins", twinId, "contributions");
    const unsub = onSnapshot(ref, (snap) => {
      let paidCount = 0;
      snap.forEach((d) => {
        if (d.data().status === "paid") paidCount += 1;
      });
      if (summaryEls[twinId]) {
        summaryEls[twinId].textContent = `${paidCount} pagos`;
      }
    });
    unsubSummaries.push(unsub);
  });
}

function subscribeLogs(twinId) {
  const logsRef = collection(db, "twins", twinId, "logs");
  const q = query(logsRef, orderBy("at", "desc"), limit(25));

  unsubLogs = onSnapshot(q, (snap) => {
    if (!historyList) return;
    const entries = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    if (entries.length === 0) {
      historyList.innerHTML = `<p class="helper-text">Ainda não há alterações registadas.</p>`;
      return;
    }
    historyList.innerHTML = entries
      .map((e) => `<div class="history-item">${describeLog(e)}</div>`)
      .join("");
  });
}

function subscribeDashboard(twinId) {
  clearDashboardSubscriptions();

  currentTwin = twinId;
  if (dashboardTitle) {
    dashboardTitle.textContent = TWINS[twinId] || twinId;
  }

  const ref = collection(db, "twins", twinId, "contributions");
  const q = query(ref, orderBy("name", "asc"));

  unsubDashboard = onSnapshot(q, (snap) => {
    rows = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    renderStats();
    renderHolders();
    renderParticipants();
  });

  subscribeLogs(twinId);
}

function renderStats() {
  let paid = 0;
  let missing = 0;

  rows.forEach((r) => {
    const amt = Number(r.amount) || 0;
    if (r.status === "paid") paid += amt;
    else missing += amt;
  });

  if (statTotalPaid) statTotalPaid.textContent = formatEur(paid);
  if (statTotalMissing) statTotalMissing.textContent = formatEur(missing);
}

function renderHolders() {
  if (!holdersList) return;
  const totals = { afonso: 0, maraia: 0, caramelo: 0 };
  const changes = { afonso: 0, maraia: 0, caramelo: 0 };

  rows.forEach((r) => {
    if (r.status !== "paid" || !r.responsible) return;
    totals[r.responsible] = (totals[r.responsible] || 0) + (Number(r.amount) || 0);
    if (r.method === "cash" && Number(r.changeDue) > 0) {
      changes[r.responsible] = (changes[r.responsible] || 0) + Number(r.changeDue);
    }
  });

  holdersList.innerHTML = "";
  Object.entries(totals).forEach(([id, amount]) => {
    const item = document.createElement("div");
    item.className = "holder-item";
    const label = RESPONSIBLES[id] || id;
    const changeSuffix = changes[id] > 0 ? ` · troco ${formatEur(changes[id])}` : "";
    item.textContent = `${label}: ${formatEur(amount)}${changeSuffix}`;
    holdersList.appendChild(item);
  });
}

function renderParticipants() {
  if (!participantsList) return;
  const q = currentSearch.trim().toLowerCase();

  const filtered = rows.filter((r) => {
    const matchStatus = currentFilter === "all" || r.status === currentFilter;
    const matchName = !q || String(r.name || "").toLowerCase().includes(q);
    return matchStatus && matchName;
  });

  participantsList.innerHTML = "";

  if (filtered.length === 0) {
    const empty = document.createElement("p");
    empty.className = "helper-text";
    empty.textContent = "Nenhum participante encontrado.";
    participantsList.appendChild(empty);
    return;
  }

  filtered.forEach((r) => {
    const isPaid = r.status === "paid";
    const isParty = r.status === "party";
    const changeDue = isPaid && r.method === "cash" ? Number(r.changeDue) || 0 : 0;

    const card = document.createElement("div");
    card.className = `card participant-item ${isPaid ? "is-paid" : isParty ? "is-party" : "is-pending"}`;

    const topRow = document.createElement("div");
    topRow.className = "participant-top";

    const nameEl = document.createElement("strong");
    nameEl.textContent = r.name || "";

    const badge = document.createElement("span");
    badge.className = `badge ${isPaid ? "badge-paid" : isParty ? "badge-party" : "badge-pending"}`;
    badge.textContent = isPaid ? "Pago" : isParty ? "Paga na festa" : "Por pagar";

    const amountEl = document.createElement("span");
    amountEl.className = "participant-amount";
    amountEl.textContent = formatEur(r.amount);

    topRow.append(nameEl, badge, amountEl);

    const metaEl = document.createElement("div");
    metaEl.className = "participant-meta";
    if (isPaid) {
      const methodLabel = r.method === "cash" ? "Dinheiro" : "MBWay";
      const respLabel = RESPONSIBLES[r.responsible] || r.responsible || "Sem responsável";
      const changeText =
        changeDue > 0
          ? ` · Deu ${formatEur(r.cashGiven)} (troco ${formatEur(changeDue)})`
          : "";
      metaEl.textContent = `${methodLabel} · Com ${respLabel}${changeText}`;
    } else if (isParty) {
      metaEl.textContent = "Vai pagar no dia da festa";
    } else {
      metaEl.textContent = "Ainda não recebido";
    }

    const controls = document.createElement("div");
    controls.className = "participant-controls";

    if (!isPaid) {
      const payBtn = document.createElement("button");
      payBtn.type = "button";
      payBtn.className = "btn-primary";
      payBtn.textContent = "Marcar pago";
      payBtn.addEventListener("click", () => openPayModal(r, "pay"));
      controls.appendChild(payBtn);

      if (!isParty) {
        const partyBtn = document.createElement("button");
        partyBtn.type = "button";
        partyBtn.className = "btn-party";
        partyBtn.textContent = "Paga na festa";
        partyBtn.addEventListener("click", async () => {
          const before = { ...r };
          const nextData = {
            status: "party",
            method: null,
            responsible: null,
            cashGiven: null,
            changeDue: 0
          };
          await updateDoc(doc(db, "twins", currentTwin, "contributions", r.id), nextData);
          await writeLog(currentTwin, "party", r.name, before, { ...before, ...nextData });
        });
        controls.appendChild(partyBtn);
      } else {
        const unpartyBtn = document.createElement("button");
        unpartyBtn.type = "button";
        unpartyBtn.className = "btn-secondary";
        unpartyBtn.textContent = "Desmarcar festa";
        unpartyBtn.addEventListener("click", async () => {
          const before = { ...r };
          const nextData = {
            status: "pending",
            method: null,
            responsible: null,
            cashGiven: null,
            changeDue: 0
          };
          await updateDoc(doc(db, "twins", currentTwin, "contributions", r.id), nextData);
          await writeLog(currentTwin, "unparty", r.name, before, { ...before, ...nextData });
        });
        controls.appendChild(unpartyBtn);
      }
    } else {
      const editBtn = document.createElement("button");
      editBtn.type = "button";
      editBtn.className = "btn-secondary";
      editBtn.textContent = "Editar";
      editBtn.addEventListener("click", () => openPayModal(r, "edit"));

      const unpayBtn = document.createElement("button");
      unpayBtn.type = "button";
      unpayBtn.className = "btn-secondary";
      unpayBtn.textContent = "Desmarcar pago";
      unpayBtn.addEventListener("click", async () => {
        const before = { ...r };
        const nextData = {
          status: "pending",
          method: null,
          responsible: null,
          cashGiven: null,
          changeDue: 0
        };
        await updateDoc(doc(db, "twins", currentTwin, "contributions", r.id), nextData);
        await writeLog(currentTwin, "unpaid", r.name, before, { ...before, ...nextData });
      });

      controls.append(editBtn, unpayBtn);
    }

    const delBtn = document.createElement("button");
    delBtn.type = "button";
    delBtn.className = "btn-text danger";
    delBtn.textContent = "Remover";
    delBtn.addEventListener("click", async () => {
      const ok = window.confirm(`Remover ${r.name} da lista?`);
      if (!ok) return;
      const before = { ...r };
      await deleteDoc(doc(db, "twins", currentTwin, "contributions", r.id));
      await writeLog(currentTwin, "deleted", r.name, before, null);
    });

    controls.appendChild(delBtn);
    card.append(topRow, metaEl, controls);
    participantsList.appendChild(card);
  });
}

payMethod?.addEventListener("change", () => {
  const existing = rows.find((item) => item.id === editingRowId);
  updateCashChangeUi(existing?.amount || 0);
});

payCashGiven?.addEventListener("input", () => {
  const existing = rows.find((item) => item.id === editingRowId);
  updateCashChangeUi(existing?.amount || 0);
});

formPay?.addEventListener("submit", async (e) => {
  e.preventDefault();
  if (!currentTwin || !editingRowId) return;

  const existing = rows.find((item) => item.id === editingRowId);
  if (!existing) return;

  const method = payMethod?.value === "cash" ? "cash" : "mbway";
  const cashInfo =
    method === "cash"
      ? computeChange(existing.amount, payCashGiven?.value)
      : { cashGiven: null, changeDue: 0 };

  const action = existing.status === "paid" ? "edited" : "paid";
  const nextData = {
    status: "paid",
    method,
    responsible: payResponsible?.value || "afonso",
    cashGiven: cashInfo.cashGiven,
    changeDue: cashInfo.changeDue
  };

  await updateDoc(doc(db, "twins", currentTwin, "contributions", editingRowId), nextData);
  await writeLog(currentTwin, action, existing.name, existing, { ...existing, ...nextData });

  closePayModal();
});

payCancel?.addEventListener("click", closePayModal);

payModal?.addEventListener("click", (e) => {
  if (e.target === payModal) closePayModal();
});

formLogin?.addEventListener("submit", async (e) => {
  e.preventDefault();
  if (loginError) loginError.textContent = "";

  const handle = (loginUser?.value || "").trim().toLowerCase();
  const pass = loginPass?.value || "";
  const email = handle.includes("@") ? handle : `${handle}@${DOMAIN}`;

  try {
    await signInWithEmailAndPassword(auth, email, pass);
  } catch {
    if (loginError) loginError.textContent = "Credenciais inválidas.";
  }
});

twinButtons.forEach((btn) => {
  btn.addEventListener("click", () => {
    const twinId = btn.dataset.twin;
    if (!twinId) return;
    subscribeDashboard(twinId);
    showScreen("dashboard");
  });
});

btnBack?.addEventListener("click", () => {
  closePayModal();
  currentTwin = null;
  clearDashboardSubscriptions();
  showScreen("select");
});

logoutButtons.forEach((btn) => {
  btn.addEventListener("click", async () => {
    closePayModal();
    clearDashboardSubscriptions();
    unsubSummaries.forEach((fn) => fn());
    unsubSummaries = [];
    currentTwin = null;
    await signOut(auth);
  });
});

searchInput?.addEventListener("input", () => {
  currentSearch = searchInput.value || "";
  renderParticipants();
});

filterButtons.forEach((btn) => {
  btn.addEventListener("click", () => {
    currentFilter = btn.dataset.filter || "all";
    filterButtons.forEach((b) => b.classList.toggle("active", b === btn));
    renderParticipants();
  });
});

formAdd?.addEventListener("submit", async (e) => {
  e.preventDefault();
  if (!currentTwin) return;

  const name = (addName?.value || "").trim();
  const amount = Number(addAmount?.value);
  if (!name || Number.isNaN(amount) || amount < 0) return;

  const data = {
    name,
    amount,
    status: "pending",
    method: null,
    responsible: null,
    cashGiven: null,
    changeDue: 0,
    createdAt: serverTimestamp()
  };

  await addDoc(collection(db, "twins", currentTwin, "contributions"), data);
  await writeLog(currentTwin, "created", name, null, data);

  formAdd.reset();
});

btnExport?.addEventListener("click", () => {
  const header = ["Nome", "Valor", "Estado", "Metodo", "Responsavel", "ValorEntregue", "Troco"];
  const lines = [
    header.join(";"),
    ...rows.map((r) => {
      const amountPt = (Number(r.amount) || 0).toFixed(2).replace(".", ",");
      const statusPt = r.status === "paid" ? "Pago" : r.status === "party" ? "Paga na festa" : "Por pagar";
      const methodPt = r.method === "cash" ? "Dinheiro" : r.method === "mbway" ? "MBWay" : "";
      const respPt = r.responsible ? (RESPONSIBLES[r.responsible] || r.responsible) : "";
      const givenPt =
        r.method === "cash" && r.cashGiven !== null && r.cashGiven !== undefined
          ? Number(r.cashGiven).toFixed(2).replace(".", ",")
          : "";
      const changePt =
        r.method === "cash" && Number(r.changeDue) > 0
          ? Number(r.changeDue).toFixed(2).replace(".", ",")
          : "";

      return [r.name, amountPt, statusPt, methodPt, respPt, givenPt, changePt]
        .map((v) => `"${String(v ?? "").replaceAll('"', '""')}"`)
        .join(";");
    })
  ];

  const bom = "\uFEFF";
  const blob = new Blob([bom + lines.join("\r\n")], {
    type: "text/csv;charset=utf-8;"
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `prenda-${currentTwin || "geral"}.csv`;
  a.click();
  URL.revokeObjectURL(url);
});

onAuthStateChanged(auth, (user) => {
  if (!user) {
    currentUserId = null;
    closePayModal();
    clearDashboardSubscriptions();
    showScreen("login");
    return;
  }

  currentUserId = (user.email || "").split("@")[0];
  const label = RESPONSIBLES[currentUserId] || currentUserId;
  if (userGreeting) userGreeting.textContent = `Olá, ${label}`;

  subscribeSummaries();
  showScreen("select");
});