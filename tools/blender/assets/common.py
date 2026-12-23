"""Materials used by more than one asset file."""
from instar import mats

mats.resin('load_nectar', '#e8a21c', '#8a4a06', '#ffd966', rough=0.06, bubbles=0.2)
mats.bark('load_fibre', '#8d9a3c', '#4c5a1c', '#c6cf74', scale=3.0, axis=1, rough=0.6)
mats.resin('load_resin', '#c4620e', '#5e2305', '#f2a13a', rough=0.12, bubbles=0.8)
mats.stone('load_grit', '#cdc6b8', '#8f8778', '#f6f2ea', scale=22, rough=0.2, cracks=0.3, sparkle=0.6)

mats.hair('hair_pale', '#6b5230', '#e6d3a6')
mats.hair('hair_dark', '#120c08', '#4a3622')
mats.hair('hair_gold', '#6a3c0c', '#e8b04a')
mats.eye('eye_dark')

# --- soil, by origin
mats.earth('soil', '#5b4027', '#2a1a0e', '#8d6b45', grain=26, bits='#c9b89a')
mats.earth('soil_paint', '#5b4027', '#2a1a0e', '#8d6b45', grain=26, team=True)
mats.earth('soil_dark', '#3a281a', '#170e08', '#64482f', grain=30)
mats.earth('soil_pale', '#8a6d4a', '#4a3520', '#c4a679', grain=24, bits='#e8dcc4')
mats.earth('clay', '#7d4a2c', '#3f2111', '#b0764b', grain=9, rough=0.8, height=0.5)
mats.earth('pellet', '#66482c', '#2d1c0f', '#96734b', grain=60)
# --- wood and fibre
mats.bark('twig', '#6d5338', '#2f2115', '#a5855c', scale=2.0)
mats.bark('twig_x', '#6d5338', '#2f2115', '#a5855c', scale=2.0, axis=0)
mats.bark('twig_mossy', '#5c4932', '#271b11', '#8f7552', scale=2.0, moss=0.5)
mats.bark('thorn', '#7a4a34', '#33170f', '#c79468', scale=2.2, rough=0.5)
mats.bark('straw', '#b79a58', '#6b5426', '#e6cf8c', scale=2.4, rough=0.6)
mats.bark('straw_x', '#b79a58', '#6b5426', '#e6cf8c', scale=2.4, axis=0, rough=0.6)
mats.bark('green_stem', '#6f8c35', '#3a4f18', '#a8c25e', scale=1.6, rough=0.5)
mats.bark('husk', '#8a6237', '#432a13', '#c49a5f', scale=1.4, rough=0.6)
mats.bark('nut', '#7b4a22', '#361b0a', '#b57b42', scale=0.8, rough=0.4)
# --- leaves; the _paint ones take the player's colour where team = 1
mats.leaf('leaf_green', '#5b8a2a', '#2f5214', '#9cc552')
mats.leaf('leaf_dry', '#8c6a35', '#4a3316', '#c39a55', dry=0.9, rough=0.7)
mats.leaf('leaf_rust', '#94481c', '#4d1f0b', '#cf8238', dry=0.6, rough=0.65)
mats.leaf('silk_paint', '#cfc4ae', '#8f8470', '#efe8d8', veins=22, rough=0.45, team=True)
mats.leaf('petal_paint', '#d8cdb8', '#a3977e', '#f5eedd', veins=14, rough=0.5, team=True)
# --- secretions, shell, stone
mats.plain('silk', 'wax', '#ded6c4', rough=0.5, vary=0.25, scale=60, bump=0.004, dark='#a59a82')
mats.plain('wax', 'wax', '#d9a743', rough=0.42, vary=0.3, scale=18, bump=0.004, dark='#8d5f1a')
mats.plain('paper', 'fibre', '#a59a86', rough=0.85, vary=0.55, scale=9, bump=0.01, dark='#5f5646')
mats.plain('shell_pale', 'wax', '#cdb48e', rough=0.35, vary=0.6, scale=7, bump=0.004, dark='#7a5836')
mats.stone('quartz', '#c9c1b2', '#8d8474', '#f7f3ea', scale=7, rough=0.24, sparkle=0.5)
mats.stone('pebble', '#8b8375', '#524b40', '#bdb4a2', scale=6, rough=0.6)
mats.stone('slate', '#5b5a5a', '#2f2e30', '#8d8b88', scale=5, rough=0.6)
mats.resin('amber', '#d9790f', '#6a2905', '#ffc04a', rough=0.08, bubbles=0.6)
mats.resin('honeydew', '#e6b23a', '#8d5a0c', '#ffe08a', rough=0.05, bubbles=0.2)
mats.glow('ember', '#ffb347', '#c2300a')
mats.glow('lantern', '#eaff8a', '#7fc21e')
# --- fungi
mats.fungus('mould', '#d8d2be', '#9a9176', '#f6f3e6')
mats.fungus('cap_red', '#a8321c', '#5c130a', '#d9603a', spots=(7, '#efe6d2'))
mats.fungus('cap_brown', '#8d6238', '#4d3119', '#c79a62')
mats.fungus('stem_pale', '#d9ceb4', '#a09272', '#f3ecd9')
