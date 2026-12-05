(function () {
  var authViews = Array.prototype.slice.call(document.querySelectorAll('[data-auth-view]'));
  var authTitle = document.getElementById('authTitle');
  var authSubtitle = document.getElementById('authSubtitle');
  var titles = {
    login: ['Login', 'Sign in to manage your tailoring business.'],
    register: ['Create account', 'Register a new Tailoring ERP account.'],
    forgot: ['Forgot password?', 'Enter the email address linked to your account.'],
    reset: ['Reset password', 'Choose a new password for your account.']
  };
  var resetToken = '';

  function showView(name) {
    authViews.forEach(function (view) {
      view.hidden = view.getAttribute('data-auth-view') !== name;
      var message = view.querySelector('[data-auth-message]');
      if (message) {
        message.textContent = '';
        message.className = 'lg-msg';
      }
    });
    authTitle.textContent = titles[name][0];
    authSubtitle.textContent = titles[name][1];
  }

  function setStatus(form, text, isSuccess) {
    var message = form.querySelector('[data-auth-message]');
    message.textContent = text;
    message.className = isSuccess ? 'lg-msg ok' : 'lg-msg';
  }

  function submitRequest(form, url, payload, onSuccess) {
    var button = form.querySelector('.lg-btn');
    button.setAttribute('aria-busy', 'true');
    setStatus(form, '', false);

    fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    }).then(function (response) {
      return response.json().then(function (data) {
        return { ok: response.ok, data: data };
      });
    }).then(function (result) {
      button.removeAttribute('aria-busy');
      if (!result.ok) {
        setStatus(form, result.data.error || 'Unable to complete this request. Please try again.', false);
        return;
      }
      onSuccess(result.data);
    }).catch(function (error) {
      console.error('Account request failed:', error);
      button.removeAttribute('aria-busy');
      setStatus(form, 'Cannot connect to the app server. Please try again.', false);
    });
  }

  document.querySelectorAll('[data-auth-target]').forEach(function (button) {
    button.addEventListener('click', function () {
      showView(button.getAttribute('data-auth-target'));
    });
  });

  document.querySelectorAll('[data-toggle-password]').forEach(function (button) {
    button.addEventListener('click', function () {
      var input = document.getElementById(button.getAttribute('data-toggle-password'));
      var show = input.type === 'password';
      input.type = show ? 'text' : 'password';
      button.setAttribute('aria-pressed', show);
      button.setAttribute('aria-label', show ? 'Hide password' : 'Show password');
      button.firstElementChild.className = show ? 'fa-regular fa-eye-slash' : 'fa-regular fa-eye';
    });
  });

  document.getElementById('loginForm').addEventListener('submit', function (event) {
    event.preventDefault();
    var form = event.currentTarget;
    var username = document.getElementById('username').value.trim();
    var password = document.getElementById('password').value;
    if (!username) return setStatus(form, 'Please enter your username.', false);
    if (!password) return setStatus(form, 'Please enter your password.', false);

    submitRequest(form, '/api/login', {
      username: username,
      password: password,
      remember: document.getElementById('rememberMe').checked
    }, function () {
      setStatus(form, 'Signed in successfully. Redirecting to your dashboard…', true);
      window.location.href = '/dashboard.html';
    });
  });

  document.getElementById('registerForm').addEventListener('submit', function (event) {
    event.preventDefault();
    var form = event.currentTarget;
    var username = document.getElementById('registerUsername').value.trim();
    var password = document.getElementById('registerPassword').value;
    var confirmation = document.getElementById('registerPasswordConfirm').value;
    if (!username) return setStatus(form, 'Please enter a username.', false);
    if (password.length < 8) return setStatus(form, 'Use a password with at least 8 characters.', false);
    if (password !== confirmation) return setStatus(form, 'The passwords do not match.', false);

    submitRequest(form, '/api/register', {
      username: username,
      password: password
    }, function () {
      showView('login');
      document.getElementById('username').value = username;
      setStatus(document.getElementById('loginForm'), 'Account created. You can now sign in.', true);
    });
  });

  document.getElementById('forgotForm').addEventListener('submit', function (event) {
    event.preventDefault();
    var form = event.currentTarget;
    var email = document.getElementById('forgotEmail').value.trim();
    if (!email) return setStatus(form, 'Please enter your account email.', false);

    submitRequest(form, '/api/forgot-password', { email: email }, function (data) {
      setStatus(form, data.message || 'If an account exists for that email, a reset link will be sent.', true);
    });
  });

  document.getElementById('resetForm').addEventListener('submit', function (event) {
    event.preventDefault();
    var form = event.currentTarget;
    var password = document.getElementById('resetPassword').value;
    var confirmation = document.getElementById('resetPasswordConfirm').value;
    if (password.length < 8) return setStatus(form, 'Use a password with at least 8 characters.', false);
    if (password !== confirmation) return setStatus(form, 'The passwords do not match.', false);

    submitRequest(form, '/api/reset-password', {
      token: resetToken,
      password: password
    }, function () {
      resetToken = '';
      window.history.replaceState(null, '', '/');
      showView('login');
      setStatus(document.getElementById('loginForm'), 'Password updated. Sign in with your new password.', true);
    });
  });

  var queryToken = new URLSearchParams(window.location.search).get('reset');
  if (queryToken) {
    if (/^[a-f0-9]{64}$/i.test(queryToken)) {
      resetToken = queryToken;
      showView('reset');
    } else {
      showView('forgot');
      setStatus(document.getElementById('forgotForm'), 'This reset link is invalid. Request a new one.', false);
    }
  }
})();
