import '../js/data/mega-extra-forms.js';
export const extraMegaForms = (env = {}) => globalThis.MEGA_EXTRA_FORMS.list(env.MEGA_EXTRA_FORMS);
export const extraMegaRequestEnv = (request, env = {}) => {
  const supported = new Set(globalThis.MEGA_EXTRA_FORMS.list(request.headers.get('X-PT-Mega-Extras')).map(form => form.dex));
  return { ...env, MEGA_EXTRA_FORMS: extraMegaForms(env).filter(form => supported.has(form.dex)).map(form => form.dex).join(',') };
};
