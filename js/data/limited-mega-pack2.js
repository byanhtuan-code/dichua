G.LIMITED_MEGA_PACK2 = Object.freeze({
  enabled: false,
  campaign: 'mega-pack2',
  status: 'DRAFT',
  transactionEnabled: false,
  forms: Object.freeze(G.MEGA_PACK2.forms.map(form => form.key)),
  guarantee: 600,
  shinyGuarantee: 1200,
  universalStone: 1500,
  counterPolicy: 'UNRESOLVED_NO_WRITES'
});
