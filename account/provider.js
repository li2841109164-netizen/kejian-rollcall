(function () {
  'use strict';
  function result(response) {
    if (response.error) throw response.error;
    return response.data;
  }
  window.createKejianProvider = function (sdk, config) {
    const app = sdk.init({env:config.envId, region:'ap-shanghai', persistence:'session',
      ...(config.publishableKey ? {accessKey:config.publishableKey} : {})});
    const auth = app.auth({persistence:'session'});
    const current = async () => {
      const user = result(await auth.getUser(true)).user;
      if (!user || !user.id || user.is_anonymous || !user.phone) throw Error('SESSION');
      return {id:user.id, phone:user.phone, name:user.user_metadata?.name || '', username:user.user_metadata?.username || ''};
    };
    return {
      async restore() {
        const {session} = result(await auth.getSession());
        return session ? current() : null;
      },
      async send(phone) {
        const challenge = result(await auth.signInWithOtp({phone,options:{shouldCreateUser:true}}));
        return async code => { result(await challenge.verifyOtp({token:code})); return current(); };
      },
      async passwordLogin(phone,password) { result(await auth.signInWithPassword({phone,password})); return current(); },
      async profile(name,username) {
        const user = await current();
        if (username !== user.username) result(await auth.updateUser({username}));
        if (name !== user.name) result(await auth.updateUser({name}));
        return current();
      },
      async passwordCode() {
        const user = await current();
        const phone = '+86 '+user.phone.replace(/[^0-9]/g,'').slice(-11);
        const verification = await auth.getVerification({phone_number:phone});
        return async (code,password) => {
          if ((await current()).id !== user.id) throw Error('SESSION');
          const verified = await auth.verify({verification_id:verification.verification_id,verification_code:code});
          const sudo = await auth.sudo({verification_token:verified.verification_token});
          await auth.setPassword({sudo_token:sudo.sudo_token,new_password:password});
        };
      },
      async logout() { const answer = await auth.signOut(); if (answer?.error) throw answer.error; },
      async call(action,expectedUid,extra={}) {
        const answer = await app.callFunction({name:'kejian-account',data:{action,expectedUid,...extra}});
        const payload = typeof answer.result==='string' ? JSON.parse(answer.result) : answer.result;
        if (!payload || payload.error) throw Error(payload?.error || 'NETWORK');
        return payload;
      }
    };
  };
})();
