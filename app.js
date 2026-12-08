const views = ['viewLanding', 'viewRegister', 'viewLogin', 'viewForgot', 'viewClient', 'viewAdmin'];

function showView(viewId) {
  views.forEach((id) => {
    const el = document.getElementById(id);
    if (el) el.classList.toggle('hidden', id !== viewId);
  });
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

let toastTimer;
function showToast(message, isError = false) {
  const toast = document.getElementById('toast');
  toast.textContent = message;
  toast.classList.toggle('error', isError);
  toast.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    toast.classList.add('hidden');
  }, 3800);
}

async function apiFetch(url, options = {}) {
  const res = await fetch(url, {
    headers: { 'Content-Type': 'application/json' },
    ...options
  });
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.error || 'Erro ao processar solicitação.');
  }
  return data;
}

document.querySelectorAll('[data-nav]').forEach((btn) => {
  btn.addEventListener('click', () => {
    showView(btn.getAttribute('data-nav'));
  });
});

document.getElementById('brandHomeLink').addEventListener('click', (e) => {
  e.preventDefault();
  bootstrapSession();
});

async function bootstrapSession() {
  try {
    const sessionData = await apiFetch('/api/me');
    const btnLogout = document.getElementById('btnLogout');

    if (!sessionData.authenticated) {
      btnLogout.classList.add('hidden');
      showView('viewLanding');
      return;
    }

    btnLogout.classList.remove('hidden');

    if (sessionData.user.role === 'admin') {
      showView('viewAdmin');
      await loadAdminClients();
    } else {
      renderClientDashboard(sessionData.user, sessionData.history);
      showView('viewClient');
    }
  } catch (err) {
    showView('viewLanding');
  }
}

function renderClientDashboard(user, history = []) {
  document.getElementById('clientNameDisplay').textContent = user.name;

  const cardVisual = document.getElementById('loyaltyCardVisual');
  const stampsGrid = document.getElementById('stampsGrid');
  const progressText = document.getElementById('cardProgressText');
  const rewardBanner = document.getElementById('rewardBanner');
  const redeemedBadge = document.getElementById('redeemedBadge');
  const historyList = document.getElementById('clientHistoryList');

  const isUnlocked = user.reward_available === 1;
  cardVisual.classList.toggle('reward-unlocked', isUnlocked);

  stampsGrid.innerHTML = '';
  for (let i = 1; i <= 6; i++) {
    const filled = i <= user.stamps;
    const slot = document.createElement('div');
    slot.className = `stamp-slot ${filled ? 'filled' : ''}`;
    slot.innerHTML = filled
      ? `<span class="stamp-icon">✦</span><span class="stamp-num">Visita ${i}</span>`
      : `<span class="stamp-icon">${i}</span><span class="stamp-num">Selo</span>`;
    stampsGrid.appendChild(slot);
  }

  const remaining = Math.max(0, 6 - user.stamps);
  progressText.textContent = `${user.stamps} de 6 visitas concluídas`;

  if (isUnlocked) {
    rewardBanner.className = 'status-card highlight-win';
    rewardBanner.innerHTML = `
      <p class="status-title">✦ Parabéns! Você conquistou 15% de desconto</p>
      <p class="status-desc">
        Seu cartão de 6 visitas está completo. Apresente esta tela no seu próximo atendimento no <strong>Studio Aires</strong> para utilizar seus <strong>15% OFF</strong> e iniciar um novo ciclo.
      </p>
    `;
  } else {
    rewardBanner.className = 'status-card';
    rewardBanner.innerHTML = `
      <p class="status-title">Falta${remaining === 1 ? '' : 'm'} ${remaining} visita${remaining === 1 ? '' : 's'} para seu benefício</p>
      <p class="status-desc">
        Continue cuidando do seu olhar no Studio Aires. Ao completar o 6º selo, seu desconto de <strong>15%</strong> será liberado automaticamente aqui.
      </p>
    `;
  }

  redeemedBadge.textContent =
    user.redeemed_count === 1
      ? '1 desconto de 15% já utilizado'
      : `${user.redeemed_count} descontos de 15% já utilizados`;

  historyList.innerHTML = '';
  if (!history.length) {
    historyList.innerHTML = '<li><span>Nenhuma movimentação registrada ainda.</span></li>';
  } else {
    history.forEach((item) => {
      const dateObj = new Date(item.created_at + 'Z');
      const formattedDate = dateObj.toLocaleDateString('pt-BR', {
        day: '2-digit',
        month: '2-digit',
        year: '2-digit'
      });
      const li = document.createElement('li');
      li.innerHTML = `
        <span>${item.description}</span>
        <span class="history-date">${formattedDate}</span>
      `;
      historyList.appendChild(li);
    });
  }
}

document.getElementById('formRegister').addEventListener('submit', async (e) => {
  e.preventDefault();
  const name = document.getElementById('regName').value;
  const email = document.getElementById('regEmail').value;
  const password = document.getElementById('regPassword').value;

  try {
    const res = await apiFetch('/api/register', {
      method: 'POST',
      body: JSON.stringify({ name, email, password })
    });
    showToast(res.message);
    e.target.reset();
    await bootstrapSession();
  } catch (err) {
    showToast(err.message, true);
  }
});

document.getElementById('formLogin').addEventListener('submit', async (e) => {
  e.preventDefault();
  const email = document.getElementById('loginEmail').value;
  const password = document.getElementById('loginPassword').value;

  try {
    const res = await apiFetch('/api/login', {
      method: 'POST',
      body: JSON.stringify({ email, password })
    });
    showToast(res.message);
    e.target.reset();
    await bootstrapSession();
  } catch (err) {
    showToast(err.message, true);
  }
});

document.getElementById('btnLogout').addEventListener('click', async () => {
  await apiFetch('/api/logout', { method: 'POST' });
  showToast('Sessão encerrada.');
  await bootstrapSession();
});

document.getElementById('formRequestReset').addEventListener('submit', async (e) => {
  e.preventDefault();
  const email = document.getElementById('forgotEmail').value;

  try {
    const res = await apiFetch('/api/forgot-password', {
      method: 'POST',
      body: JSON.stringify({ email })
    });
    const confirmForm = document.getElementById('formConfirmReset');
    const banner = document.getElementById('demoCodeBanner');
    confirmForm.classList.remove('hidden');

    if (res.demoCode) {
      banner.classList.remove('hidden');
      banner.innerHTML = `Código de verificação gerado: <strong>${res.demoCode}</strong> (válido por 15 min).`;
    }
    showToast(res.message);
  } catch (err) {
    showToast(err.message, true);
  }
});

document.getElementById('formConfirmReset').addEventListener('submit', async (e) => {
  e.preventDefault();
  const email = document.getElementById('forgotEmail').value;
  const code = document.getElementById('resetCode').value;
  const newPassword = document.getElementById('resetNewPassword').value;

  try {
    const res = await apiFetch('/api/reset-password', {
      method: 'POST',
      body: JSON.stringify({ email, code, newPassword })
    });
    showToast(res.message);
    document.getElementById('formConfirmReset').classList.add('hidden');
    e.target.reset();
    showView('viewLogin');
  } catch (err) {
    showToast(err.message, true);
  }
});

async function loadAdminClients(searchQuery = '') {
  try {
    const query = searchQuery ? `?search=${encodeURIComponent(searchQuery)}` : '';
    const { clients } = await apiFetch(`/api/admin/clients${query}`);

    const listEl = document.getElementById('adminClientsList');
    const statsEl = document.getElementById('adminStatsSummary');

    const readyCount = clients.filter((c) => c.reward_available === 1).length;
    statsEl.innerHTML = `
      <span class="stat-pill">${clients.length} cliente${clients.length === 1 ? '' : 's'}</span>
      <span class="stat-pill">${readyCount} com 15% disponível</span>
    `;

    if (!clients.length) {
      listEl.innerHTML = `
        <div class="status-card">
          <p class="status-desc">Nenhuma cliente encontrada para este filtro.</p>
        </div>
      `;
      return;
    }

    listEl.innerHTML = '';
    clients.forEach((client) => {
      const hasReward = client.reward_available === 1;
      const card = document.createElement('article');
      card.className = `client-admin-card ${hasReward ? 'has-reward' : ''}`;

      let miniDotsHtml = '';
      for (let i = 1; i <= 6; i++) {
        miniDotsHtml += `<span class="mini-dot ${i <= client.stamps ? 'active' : ''}">${i}</span>`;
      }

      card.innerHTML = `
        <div class="client-admin-top">
          <div>
            <h2 class="client-admin-name">${escapeHtml(client.name)}</h2>
            <p class="client-admin-email">${escapeHtml(client.email)}</p>
          </div>
          ${
            hasReward
              ? `<span class="reward-alert-pill">✦ 15% OFF Disponível</span>`
              : `<span class="cycle-badge">${client.stamps}/6 visitas • ${client.redeemed_count} resgate(s)</span>`
          }
        </div>

        <div class="stamps-mini-row" aria-label="${client.stamps} de 6 visitas">
          ${miniDotsHtml}
        </div>

        <div class="admin-actions-row">
          <button
            type="button"
            class="btn-admin-add"
            data-action="add"
            data-id="${client.id}"
            ${hasReward ? 'disabled' : ''}
          >
            + Marcar visita (${Math.min(6, client.stamps + 1)}/6)
          </button>

          <button
            type="button"
            class="btn-admin-undo"
            data-action="undo"
            data-id="${client.id}"
            ${client.stamps === 0 ? 'disabled' : ''}
          >
            Desfazer última
          </button>

          ${
            hasReward
              ? `<button
                  type="button"
                  class="btn-admin-redeem"
                  data-action="redeem"
                  data-id="${client.id}"
                >
                  ✓ Confirmar uso dos 15% OFF e iniciar novo ciclo
                </button>`
              : ''
          }
        </div>
      `;

      listEl.appendChild(card);
    });
  } catch (err) {
    showToast(err.message, true);
  }
}

document.getElementById('adminClientsList').addEventListener('click', async (e) => {
  const btn = e.target.closest('button[data-action]');
  if (!btn) return;

  const action = btn.getAttribute('data-action');
  const id = btn.getAttribute('data-id');
  const currentSearch = document.getElementById('adminSearchInput').value;

  try {
    let endpoint = '';
    if (action === 'add') endpoint = `/api/admin/clients/${id}/add-stamp`;
    if (action === 'undo') endpoint = `/api/admin/clients/${id}/remove-stamp`;
    if (action === 'redeem') endpoint = `/api/admin/clients/${id}/redeem`;

    const res = await apiFetch(endpoint, { method: 'POST' });
    showToast(res.message);
    await loadAdminClients(currentSearch);
  } catch (err) {
    showToast(err.message, true);
  }
});

let searchTimeout;
document.getElementById('adminSearchInput').addEventListener('input', (e) => {
  clearTimeout(searchTimeout);
  searchTimeout = setTimeout(() => {
    loadAdminClients(e.target.value);
  }, 220);
});

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

bootstrapSession();