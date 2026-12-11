'use strict';
const cloudbase = require('@cloudbase/node-sdk');
const { handle } = require('./store');
const app = cloudbase.init({ env: cloudbase.SYMBOL_CURRENT_ENV });
exports.main = async (event) => {
  const identity = app.auth().getUserInfo();
  return handle(event, identity, app.database().collection('kejian_workspaces'));
};
