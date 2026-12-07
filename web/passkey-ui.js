const action = document.querySelector('#passkey-action');
const status = document.querySelector('#passkey-status');
async function post(path, body) {
  const result = await fetch('/entrar/chave/' + path, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body)
  });
  const value = await result.json();
  if (!result.ok) throw new Error(value.error);
  return value;
}

action.addEventListener('click', async () => {
  if (action.dataset.mode === 'start') {
    location.assign('/entrar/chave/iniciar');
    return;
  }
  const register = action.dataset.mode === 'register';
  const route = register ? 'cadastrar' : 'login';
  action.disabled = true;
  try {
    const optionsJSON = await post(route + '/opcoes', {});
    const credential = register ? await SimpleWebAuthnBrowser.startRegistration({optionsJSON}) :
      await SimpleWebAuthnBrowser.startAuthentication({optionsJSON});
    await post(route + '/verificar', credential);
    location.assign('/');
  } catch (error) {
    status.textContent = error.name === 'NotAllowedError' ? 'A confirmação foi cancelada. Tente novamente.' : error.message;
    action.disabled = false;
  }
});
