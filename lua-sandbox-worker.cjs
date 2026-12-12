const { parentPort } = require('worker_threads');
const { LuaFactory } = require('wasmoon');
let factory331;
let sequence331=Promise.resolve();

const SUPPORTED_HOOKS = Object.freeze([
  'ModifyCalculatedStat','BeforeMoveStep','AfterArmor','AfterShieldBlock','OnRollFinalized','OnPreparedAction','OnDeviceCommandFinished',
  'ModifyEquipmentBaseStat','ModifyEquipmentEffectiveStat','BeforeAberrationApply',
  'BeforeRoll','AfterRoll','OnKnockedDown','OnStandUp','OnForcedMove',
  'OnActionDeclared','OnActionFinished','BeforeAttackRoll','AfterAttackRoll','OnAttackResolved','OnMiss','OnDamageApplied','OnHealApplied','OnMoveStart','OnMoveStep','OnMoveEnd','OnPositionChanged','OnUnitEnter','OnUnitLeave','OnConditionChanged','OnModifierChanged','OnRoundStart','OnRoundEnd','OnBattleStart','OnSceneStart','GetCostMode','GetEventScope',
  'OnAttackDeclared','BeforeDefenseReroll','AfterAttackOutcome','OnReactionSpent','BeforeKnockdown',
  'OnShotFired',
  'BeforeAttackStart',
  'OnHit',
  'BeforeDamage',
  'OnTakeDamage',
  'OnAbilityPhaseStart',
  'OnAbilityExecuted',
  'GetBehavior',
  'GetCastRange',
  'GetAOERadius',
  'GetThinkerDuration',
  'GetThinkerInterval',
  'OnThinkerInterval',
  'OnThinkerDestroyed',
  'OnTurnStart',
  'OnTurnEnd'
]);

function finiteNumber(value, fallback = 0) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function toLuaLiteral(value, depth = 0) {
  if (depth > 24) return 'nil';
  if (value == null) return 'nil';
  if (typeof value === 'boolean') return value ? 'true' : 'false';
  if (typeof value === 'number') return String(finiteNumber(value, 0));
  if (typeof value === 'string') return JSON.stringify(value).replace(/\u2028|\u2029/g, ' ');
  if (Array.isArray(value)) return `{${value.map(item => toLuaLiteral(item, depth + 1)).join(',')}}`;
  if (typeof value === 'object') {
    const rows = [];
    for (const [key, item] of Object.entries(value)) {
      rows.push(`[${toLuaLiteral(String(key), depth + 1)}]=${toLuaLiteral(item, depth + 1)}`);
    }
    return `{${rows.join(',')}}`;
  }
  return 'nil';
}

const PRELUDE = String.raw`
local __input = __INPUT_PLACEHOLDER__
local __commands = {}
local __commandLimit = 128

local function __num(value, fallback)
  local parsed = tonumber(value)
  if parsed == nil or parsed ~= parsed or parsed == math.huge or parsed == -math.huge then return fallback or 0 end
  return parsed
end
local function __id(value)
  if type(value) == 'table' and value.__unitId then return tostring(value.__unitId) end
  return tostring(value or '')
end
local function __push(row)
  if #__commands >= __commandLimit then error('Превышен лимит команд Lua (' .. __commandLimit .. ')') end
  __commands[#__commands + 1] = row
  return row
end
local function __contains(rows, wanted)
  wanted = tostring(wanted or '')
  for _, value in ipairs(rows or {}) do if tostring(value) == wanted then return true end end
  return false
end

local VectorMeta = {}
VectorMeta.__index = VectorMeta
function Vector(x, y) return setmetatable({ x = __num(x), y = __num(y) }, VectorMeta) end
function VectorMeta.__add(a, b) return Vector(__num(a.x) + __num(b.x), __num(a.y) + __num(b.y)) end
function VectorMeta.__sub(a, b) return Vector(__num(a.x) - __num(b.x), __num(a.y) - __num(b.y)) end
function VectorMeta.__mul(a, b)
  if type(a) == 'number' then return Vector(a * __num(b.x), a * __num(b.y)) end
  if type(b) == 'number' then return Vector(__num(a.x) * b, __num(a.y) * b) end
  return __num(a.x) * __num(b.x) + __num(a.y) * __num(b.y)
end
function VectorMeta:Length2D() return math.sqrt(__num(self.x) ^ 2 + __num(self.y) ^ 2) end
function VectorMeta:Normalized()
  local length = self:Length2D()
  if length <= 0 then return Vector(0, 0) end
  return Vector(self.x / length, self.y / length)
end

local Unit = {}
Unit.__index = Unit
local __units = {}
local __unitOrder = {}
for _, row in ipairs(__input.units or {}) do
  local id = tostring(row.id or '')
  __units[id] = setmetatable({ __unitId = id, __data = row }, Unit)
  __unitOrder[#__unitOrder + 1] = __units[id]
end
local function __unit(value) return __units[__id(value)] end

function Unit:GetId() return self.__unitId end
function Unit:GetName() return tostring(self.__data.name or self.__unitId) end
function Unit:IsPlayer() return tostring(self.__data.kind or '') == 'player' end
function Unit:IsNPC() return tostring(self.__data.kind or '') == 'npc' end
function Unit:IsAlive() return self:GetHealth() > 0 end
function Unit:IsDead() return self.__data.dead == true end
function Unit:CanRecoverHealth() return not self:IsDead() and self.__data.healthRecoveryBlocked~=true end
function Unit:IsDeviceLinked() return self.__data.linkedDevice == true end
function Unit:IsDrone() return self.__data.kind=='drone' end
function Unit:IsTurret() return self.__data.kind=='turret' end
function Unit:WeaponNeedsPreparation(slot)
  for _,item in ipairs(self:GetEquippedItems()) do
    if item.slot==slot then return item.needsPreparation==true end
  end
  return false
end
function PrepareWeapon(unit,slot)
  return __push({kind='prepare_weapon312',unitId=__id(unit),slot=tostring(slot)})
end
function Unit:GetHealth() return __num(self.__data.hpCurrent) end
function Unit:GetMaxHealth() return __num(self.__data.hpMax) end
function Unit:GetInjuryPoints() return math.max(0, math.min(10, math.floor(__num(self.__data.injuryPoints)))) end
function Unit:HealInjuryPoints(amount) return HealInjuryPoints(self, amount) end
function Unit:AddInjuryPoints(amount) return AddInjuryPoints(self, amount) end
function Unit:SetInjuryPoints(amount) return SetInjuryPoints(self, amount) end
function Unit:GetInjuryDegree() return math.max(0, math.min(5, math.floor(__num(self.__data.injuryDegree)))) end
function Unit:GetCheckPenalty() return math.max(0, __num(self.__data.checkPenalty)) end
function Unit:HasCheckDisadvantage() return self.__data.checkDisadvantage == true end
function Unit:IsHeavyWeaponRestricted() return self.__data.heavyWeaponRestricted == true end
function Unit:GetStat(name) return __num((self.__data.stats or {})[tostring(name or '')]) end
function Unit:GetStrength() return self:GetStat('strength') end
function Unit:GetDexterity() return self:GetStat('dexterity') end
function Unit:GetEndurance() return self:GetStat('endurance') end
function Unit:GetIntelligence() return self:GetStat('intelligence') end
function Unit:GetWill() return self:GetStat('will') end
function Unit:GetDroneActions() return math.max(0,__num(self.__data.droneActions225)) end
function Unit:DroneActions() return self:GetDroneActions() end
function Unit:GetMaxDroneActions() return math.max(0,__num(self.__data.droneActionsMax225)) end
function Unit:IsDroneShareVision() return self.__data.droneShareVision225 == true end
function DroneActions(unit) local u=__unit(unit);return u and u:GetDroneActions() or 0 end
function IsDroneShareVision(unit) local u=__unit(unit);return u ~= nil and u:IsDroneShareVision() end
function Unit:GetGlory() return self:GetStat('glory') end
function Unit:GetDefense() return self:GetStat('defense') end
function Unit:GetArmorClass() return self:GetStat('armorClass') end
function Unit:GetBaseArmorClass() return self:GetStat('baseArmorClass') end
function Unit:GetShieldArmorClass() return self:GetStat('shieldArmorClass') end
function Unit:GetAbsorption(source)
  source = string.lower(tostring(source or 'all'))
  if source == 'base' then return self:GetStat('baseAbsorption') end
  if source == 'armor' then return self:GetStat('armorAbsorption') end
  if source == 'shield' then return self:GetStat('shieldAbsorption') end
  if source == 'cover' then return self:GetStat('coverAbsorption') end
  return self:GetStat('absorption')
end
function Unit:GetDamageAbsorption(source) return self:GetAbsorption(source) end
function Unit:GetArmorAbsorption() return self:GetAbsorption('armor') end
function Unit:GetShieldAbsorption() return self:GetAbsorption('shield') end
function Unit:GetAbsOrigin()
 if self.__data.pendingPosition323 then error('Позиция меняется по маршруту: читайте подтверждённую позицию в OnPositionChanged/OnMoveEnd') end
 return Vector(self.__data.x, self.__data.y)
end
function Unit:SetAbsOrigin(position)
  if type(position) ~= 'table' then error('SetAbsOrigin ожидает Vector(x, y)') end
  return __push({ kind = 'move_to', unitId = self:GetId(), x = __num(position.x), y = __num(position.y) })
end
function Unit:DistanceTo(other)
  local distances = self.__data.distances or {}
  return __num(distances[__id(other)], 999999)
end
function Unit:IsAlly(other)
  other = __unit(other)
  return other ~= nil and tostring(self.__data.teamId or '') ~= '' and tostring(self.__data.teamId) == tostring(other.__data.teamId or '')
end
function Unit:IsEnemy(other) return __unit(other) ~= nil and not self:IsAlly(other) and self:GetId() ~= __id(other) end
function Unit:HasAbility(id) return __contains(self.__data.abilities, id) end
function Unit:HasSkill(id) return self:HasAbility(id) end
function Unit:IsTrained(id) return __contains(self.__data.trained, id) end
function Unit:GetInventory() return self.__data.inventory or {} end
function Unit:GetEquippedItems() return self.__data.equipped or {} end
function Unit:GetItemCount(id)
  id = tostring(id or '')
  local count = 0
  for _, row in ipairs(self:GetInventory()) do if tostring(row.itemId or row.id or '') == id then count = count + math.max(0, math.floor(__num(row.qty))) end end
  -- NPCs usually expose a loadout, not a player inventory. Treat each loadout
  -- entry as one owned item so HasItem works for scripted NPC abilities.
  if count == 0 and self:IsNPC() then
    for _, row in ipairs(self:GetEquippedItems()) do if tostring(row.itemId or row.id or '') == id then count = count + math.max(1, math.floor(__num(row.qty, 1))) end end
  end
  return count
end
function Unit:HasItem(id, minimum)
  local required = math.max(1, math.floor(__num(minimum, 1)))
  return self:GetItemCount(id) >= required or (required == 1 and self:HasEquippedItem(id))
end
function Unit:HasItemType(itemType, minimum)
  itemType = string.lower(tostring(itemType or ''))
  local count = 0
  for _, row in ipairs(self:GetInventory()) do if string.lower(tostring(row.type or '')) == itemType then count = count + math.max(0, math.floor(__num(row.qty))) end end
  if count == 0 and self:IsNPC() then
    for _, row in ipairs(self:GetEquippedItems()) do if string.lower(tostring(row.type or '')) == itemType then count = count + math.max(1, math.floor(__num(row.qty, 1))) end end
  end
  return count >= math.max(1, math.floor(__num(minimum, 1)))
end
function Unit:HasEquippedItem(id)
  id = tostring(id or '')
  for _, row in ipairs(self:GetEquippedItems()) do if tostring(row.itemId or row.id or '') == id then return true end end
  return false
end
function Unit:IsItemEquipped(id) return self:HasEquippedItem(id) end
function Unit:HasEquippedType(itemType)
  itemType = string.lower(tostring(itemType or ''))
  for _, row in ipairs(self:GetEquippedItems()) do if string.lower(tostring(row.type or '')) == itemType then return true end end
  return false
end
function Unit:IsItemTypeEquipped(itemType) return self:HasEquippedType(itemType) end
function Unit:GetEquippedItem(slot)
  slot = tostring(slot or '')
  for _, row in ipairs(self:GetEquippedItems()) do if tostring(row.slot or '') == slot then return tostring(row.itemId or row.id or '') end end
  return nil
end
function Unit:GetEquippedItemData(slot)
  slot = tostring(slot or '')
  for _, row in ipairs(self:GetEquippedItems()) do
    if tostring(row.slot or '') == slot or tostring(row.itemId or row.id or '') == slot or (row.instanceId and tostring(row.instanceId) == slot) then return row end
  end
  for _, row in ipairs(self:GetInventory()) do
    if tostring(row.itemId or row.id or '') == slot or (row.instanceId and tostring(row.instanceId) == slot) then return row end
  end
  return nil
end
-- Equipment getters return item contributions, without character/temporary bonuses.
local function equipmentStat311(unit, slot, stat, field)
  local item = unit:GetEquippedItemData(slot)
  if not item or not item.slot then return nil end
  return (item[field] or {})[tostring(stat or '')]
end
function Unit:GetEquipmentBaseStat(slot, stat) return equipmentStat311(self, slot, stat, 'baseStats') end
function Unit:GetEquipmentEffectiveStat(slot, stat) return equipmentStat311(self, slot, stat, 'effectiveStats') end
function Unit:GetEquipmentAberrations(slot)
  local item = self:GetEquippedItemData(slot)
  return item and item.aberrations or {}
end
function Unit:GetEquipmentModifications(slot)
  local item = self:GetEquippedItemData(slot)
  return item and item.attachments or {}
end
function Unit:HasReaction() return self.__data.reactionAvailable == true end
function Unit:IsReactionAvailable() return self:HasReaction() end
function Unit:HasAction() return self.__data.actionAvailable == true end
function Unit:IsActionAvailable() return self:HasAction() end
function Unit:GetMovementSpent() return math.max(0, __num(self.__data.movementSpent)) end
function Unit:GetMovementRemaining() return math.max(0, __num(self.__data.movementRemaining)) end
function Unit:GetMovementMode() return tostring(self.__data.movementMode or 'ground') end
function Unit:IsFlying() return self:GetMovementMode() == 'flight' end
function Unit:IsSwimming() return self:GetMovementMode() == 'swim' end
function Unit:IsClimbing() return self:GetMovementMode() == 'climb' end
function Unit:HasCondition(name) return (self.__data.conditions or {})[tostring(name or '')] == true end
function Unit:IsDying() return self:HasCondition('dying') end
function Unit:IsStabilized() return self:HasCondition('stabilized') end
function Unit:IsProne() return self:HasCondition('prone') end
function Unit:IsStunned() return self:HasCondition('stunned') end
function Unit:IsGrappled() return self:HasCondition('grappled') end
function Unit:IsUnconscious() return self:HasCondition('unconscious') end
function Unit:AreHandsBusy() return self:HasCondition('handsBusy') end
function Unit:GetAmmo(slot)
  local row = self:GetEquippedItemData(slot)
  return row and math.max(0, math.floor(__num(row.ammo))) or 0
end
function Unit:GetMagazineSize(slot)
  local row = self:GetEquippedItemData(slot)
  return row and math.max(0, math.floor(__num(row.magazineSize))) or 0
end
function Unit:GetAmmoType(slot)
  local row = self:GetEquippedItemData(slot)
  return row and tostring(row.ammoTypeId or '') or ''
end
function Unit:IsWeaponEmpty(slot) return self:GetMagazineSize(slot) > 0 and self:GetAmmo(slot) <= 0 end
function Unit:GetItemInstanceId(slot)
  local row = self:GetEquippedItemData(slot)
  return row and tostring(row.instanceId or '') or ''
end
function Unit:GetDurability(slot)
  local row = self:GetEquippedItemData(slot)
  return row and math.max(0, __num(row.durability)) or 0
end
function Unit:GetMaxDurability(slot)
  local row = self:GetEquippedItemData(slot)
  return row and math.max(0, __num(row.durabilityMax)) or 0
end
function Unit:IsItemBroken(slot)
  local row = self:GetEquippedItemData(slot)
  return row ~= nil and (row.broken == true or (__num(row.durabilityMax) > 0 and __num(row.durability) <= 0))
end
function Unit:IsShieldDestroyed(slot) return self:IsItemBroken(slot or 'primaryWeapon') end
function Unit:GetCharges(slot)
  local row = self:GetEquippedItemData(slot)
  return row and math.max(0, math.floor(__num(row.charges))) or 0
end
function Unit:GetMaxCharges(slot)
  local row = self:GetEquippedItemData(slot)
  return row and math.max(0, math.floor(__num(row.chargesMax))) or 0
end
function Unit:HasCharges(slot, minimum) return self:GetCharges(slot) >= math.max(1, math.floor(__num(minimum, 1))) end
function Unit:HasModifier(id) return __contains(self.__data.modifiers, id) end
function Unit:Heal(amount, source) return Heal(source or self, self, amount) end
function Unit:HealInjury(amount) return HealInjury(self, amount) end
function Unit:InflictDamage(target, amount, spec) return InflictDamage(self, target, amount, spec) end

local Source = {}
Source.__index = Source
local __source = setmetatable({ __data = __input.source or {} }, Source)
function Source:GetId() return tostring(self.__data.id or '') end
function Source:GetName() return tostring(self.__data.name or self:GetId()) end
function Source:GetKind() return tostring(self.__data.kind or '') end
function Source:GetCaster() return __unit(self.__data.ownerId) end
function Source:GetOwner() return self:GetCaster() end
function Source:HasTag(tag) return __contains(self.__data.tags, tag) end
function Source:GetBehavior() return tostring(self.__data.behavior or 'scripted') end
function Source:GetCastRange() return __num(self.__data.castRange) end
function Source:GetAOERadius() return __num(self.__data.areaRadius) end
function Source:GetThinkerDuration() return __num(self.__data.thinkerDuration) end
function Source:GetThinkerInterval() return __num(self.__data.thinkerInterval, 1) end

ABILITY_BEHAVIOR_SCRIPTED = 'scripted'
ABILITY_BEHAVIOR_NO_TARGET = 'no_target'
ABILITY_BEHAVIOR_SELF = 'self'
ABILITY_BEHAVIOR_UNIT_TARGET = 'unit_target'
ABILITY_BEHAVIOR_POINT = 'point'
ABILITY_BEHAVIOR_AREA = 'area'
ABILITY_BEHAVIOR_AURA = 'aura'
ABILITY_BEHAVIOR_PERSISTENT_AREA = 'persistent_area'
ABILITY_BEHAVIOR_TOGGLE_AURA = 'toggle_aura'

local function __damageSpec(spec, defaultSource)
  spec = type(spec) == 'table' and spec or {}
  return {
    absorptionSource = tostring(spec.absorptionSource or spec.source or defaultSource or 'all'),
    penetration = math.max(0, __num(spec.penetration)),
    ignoreAbsorption = math.max(0, __num(spec.ignoreAbsorption or spec.ignore)),
    ignorePercent = math.max(0, math.min(100, __num(spec.ignorePercent)))
  }
end
function InflictDamage(caster, target, damage, spec)
  if __unit(target) == nil then error('InflictDamage: цель не найдена') end
  local row = __damageSpec(spec, 'none')
  if type(spec) == 'table' and spec.damageType ~= nil then local t=string.lower(tostring(spec.damageType)); if not ({kinetic=true,energy=true,electric=true,explosive=true,gas=true})[t] then error('InflictDamage: неизвестный тип урона') end; row.damageType=t end
  row.kind = 'damage'; row.casterId = __id(caster); row.targetId = __id(target); row.amount = __num(damage)
  return __push(row)
end
function Heal(caster, target, amount, spec)
  if __unit(target) == nil then error('Heal: цель не найдена') end
  return __push({ kind = 'heal', casterId = __id(caster), targetId = __id(target), amount = __num(amount), preserveCritical321 = type(spec)=='table' and spec.preserveCritical==true })
end
function HealInjury(target, amount)
  if __unit(target) == nil then error('HealInjury: цель не найдена') end
  local value = __num(amount)
  if value <= 0 or value ~= math.floor(value) then error('HealInjury: укажите положительное целое число степеней') end
  return __push({ kind = 'heal_injury', targetId = __id(target), amount = math.min(5, value) })
end
local function __injuryPoints(target, amount, kind)
  if __unit(target) == nil then error('InjuryPoints: цель не найдена') end
  local value = __num(amount)
  if value < 0 or value ~= math.floor(value) then error('InjuryPoints: укажите неотрицательное целое число') end
  return __push({kind=kind, targetId=__id(target), amount=math.min(10, value)})
end
function HealInjuryPoints(target, amount) return __injuryPoints(target, amount, 'heal_injury_points') end
function AddInjuryPoints(target, amount) return __injuryPoints(target, amount, 'add_injury_points') end
function SetInjuryPoints(target, amount) return __injuryPoints(target, amount, 'set_injury_points') end
function ReduceDamage(amount) return __push({ kind = 'reduce_damage', amount = __num(amount) }) end
function AddDamage(amount, spec)
  local row = __damageSpec(spec, 'all'); row.kind = 'add_damage'; row.amount = __num(amount); return __push(row)
end
function SetDamage(amount) return __push({ kind = 'set_damage', amount = __num(amount) }) end
function AddAttackBonus(amount) return __push({ kind = 'add_attack_bonus', amount = __num(amount) }) end
function AddDefenseBonus(amount) return __push({ kind = 'add_defense_bonus', amount = __num(amount) }) end
function SetArmorPenetration(amount, source) return __push({ kind = 'set_armor_penetration', amount = math.max(0, __num(amount)), absorptionSource = tostring(source or 'all') }) end
function IgnoreAbsorption(amount, source)
  if type(amount) == 'table' then
    return __push({ kind = 'ignore_absorption', amount = math.max(0, __num(amount.amount or amount.flat)), percent = math.max(0, math.min(100, __num(amount.percent))), absorptionSource = tostring(amount.source or amount.absorptionSource or 'all') })
  end
  return __push({ kind = 'ignore_absorption', amount = math.max(0, __num(amount)), percent = 0, absorptionSource = tostring(source or 'all') })
end
function SpendReaction(unit) return __push({ kind = 'spend_reaction', unitId = __id(unit) }) end
function RestoreReaction(unit) return __push({ kind = 'restore_reaction', unitId = __id(unit) }) end
function SpendAction(unit) return __push({ kind = 'spend_action', unitId = __id(unit) }) end
function RestoreAction(unit) return __push({ kind = 'restore_action', unitId = __id(unit) }) end
function SpendMovement(unit, amount) return __push({ kind = 'spend_movement', unitId = __id(unit), amount = math.max(0, __num(amount)) }) end
function RestoreMovement(unit, amount)
  if amount == nil then return __push({ kind = 'restore_movement', unitId = __id(unit), all = true }) end
  return __push({ kind = 'restore_movement', unitId = __id(unit), amount = math.max(0, __num(amount)) })
end
function SetCondition(unit, name, enabled) if name=='panic' or name=='shaken' then return end return __push({ kind = 'set_condition', unitId = __id(unit), name = tostring(name or ''), enabled = enabled ~= false }) end
function SetDying(unit, enabled) return SetCondition(unit, 'dying', enabled) end
function SetStabilized(unit, enabled) return SetCondition(unit, 'stabilized', enabled) end
function SetProne(unit, enabled) return SetCondition(unit, 'prone', enabled) end
function SetStunned(unit, enabled) return SetCondition(unit, 'stunned', enabled) end
function SetGrappled(unit, enabled) return SetCondition(unit, 'grappled', enabled) end
function SetUnconscious(unit, enabled) return SetCondition(unit, 'unconscious', enabled) end
function SetHandsBusy(unit, enabled) return SetCondition(unit, 'handsBusy', enabled) end
function SetMovementMode(unit, mode) return __push({ kind = 'set_movement_mode', unitId = __id(unit), mode = tostring(mode or 'ground') }) end
function Reload(unit, slot) return __push({ kind = 'reload', unitId = __id(unit), slot = tostring(slot or 'primaryWeapon') }) end
function SpendCharges(unit, slot, amount) return __push({ kind = 'spend_charges', unitId = __id(unit), slot = tostring(slot or ''), amount = math.max(1, math.floor(__num(amount, 1))) }) end
function UseCharges(unit, slot, amount) return SpendCharges(unit, slot, amount) end
function DamageItem(unit, slot, amount) return __push({ kind = 'damage_item', unitId = __id(unit), slot = tostring(slot or ''), amount = math.max(0, __num(amount, 1)) }) end
function WearItem(unit, slot, amount) return DamageItem(unit, slot, amount) end
function BreakItem(unit, slot) return __push({ kind = 'break_item', unitId = __id(unit), slot = tostring(slot or '') }) end
function StandardAttack(attacker, target, spec)
  spec = type(spec) == 'table' and spec or {}
  local targets={};for _,unit in ipairs(spec.targets or {}) do targets[#targets+1]=__id(unit) end
  return __push({ targetIds312=targets,kind = 'standard_attack', attackerId = __id(attacker), targetId = __id(target), slot = tostring(spec.slot or spec.weaponSlot or ''), weaponId = tostring(spec.weaponId or ''), consumeAction = spec.consumeAction ~= false, mode312 = spec.mode == 'weapon' and 'weapon' or 'single', source312 = tostring(spec.source or '') })
end
function AddCredits(unit, amount, operationId) return __push({ kind = 'add_credits', unitId = __id(unit), amount = math.floor(__num(amount)), operationId = tostring(operationId or '') }) end

-- v312: commands are plans; only the renderer mutates the live runtime.
function AddRollBonus(amount) return __push({kind='roll_bonus312',amount=__num(amount)}) end
local __rerollRequested312=false
function RequestReroll(reason)
 local roll=(__SCRIPT_PARAMS or {}).rollContext;if not roll then error('RequestReroll разрешён только в событии броска') end
 if __rerollRequested312 or roll.rerolled or roll.rerollPending or roll.finalized then return false end
 __rerollRequested312=true;__push({kind='reroll312',reason=tostring(reason or 'Обязательный физический переброс')});return true
end
function ModifyPhysicalCover(amount) return __push({kind='cover312',amount=__num(amount)}) end
function IgnorePhysicalCover() return __push({kind='cover312',ignore=true}) end
function AddPrimaryDamage(amount)
  return __push({kind='add_primary_damage312',amount=__num(amount)})
end
function ConsumeInventoryItem(unit,item,amount)
  return __push({kind='consume_inventory312',unitId=__id(unit),itemId=tostring(item),amount=math.max(1,math.floor(__num(amount,1)))})
end
function ConsumeLoadedAmmo(unit,item,ammo)
  return __push({kind='consume_loaded312',unitId=__id(unit),itemId=tostring(item),ammoId=tostring(ammo)})
end
function RepairItem(unit,slot)
  return __push({kind='repair_item312',unitId=__id(unit),slot=tostring(slot)})
end
function LoseHealth(unit,amount,spec)
  return __push({kind='lose_health312',unitId=__id(unit),amount=math.max(0,__num(amount)),lockHealing=type(spec)=='table' and spec.lockHealing==true})
end
function ReplaceDefenseRoll(natural)
  return __push({kind='replace_defense_roll312',natural=math.max(1,math.min(20,math.floor(__num(natural))))})
end
function BlockShield(unit,slot,amount,damageType)
  return __push({kind='shield_block312',unitId=__id(unit),slot=tostring(slot or 'secondaryWeapon'),amount=amount~=nil and math.max(0,__num(amount)) or nil,damageType=damageType})
end
function MoveRoute(unit,point,spec)
  spec=type(spec)=='table' and spec or {};if type(point)~='table' then error('MoveRoute ожидает Vector') end
  return __push({kind='route312',unitId=__id(unit),x=__num(point.x),y=__num(point.y),budget=spec.budget~=nil and math.max(0,__num(spec.budget)) or nil,additional=spec.additional==true})
end
function DisplaceUnit(unit,point,spec)
 spec=type(spec)=='table' and spec or {};if not __unit(unit) or type(point)~='table' then error('DisplaceUnit ожидает участника и Vector') end
 return __push({kind='displace323',unitId=__id(unit),x=__num(point.x),y=__num(point.y),checkCollision204=spec.checkCollision~=false})
end
function StopMovement(reason) return __push({kind='stop_route312',reason=tostring(reason or '')}) end
function Grapple(holder,target) return __push({kind='grapple312',unitId=__id(holder),targetId=__id(target)}) end
function ReleaseGrapple(unit) return __push({kind='release_grapple312',unitId=__id(unit)}) end
function ApplyCombatRestriction(unit,spec)
  spec=type(spec)=='table' and spec or {}
  if not ({no_reactions=true,no_movement=true,next_attack_disadvantage=true})[spec.kind] then error('Неизвестное ограничение') end
  return __push({kind='restriction312',unitId=__id(unit),effectKind=spec.kind,id=tostring(spec.id or ''),duration312=spec.duration or {scope='turn',count=1,phase='start',unitId=__id(unit)},uses=spec.kind=='next_attack_disadvantage' and 1 or -1})
end
function PrepareAction(unit,spec)
  spec=type(spec)=='table' and spec or {};local action=tostring(spec.action or 'attack')
  if not ({attack=true,move=true,script=true})[action] then error('Неизвестная заготовка') end
  return __push({kind='prepare312',unitId=__id(unit),id=tostring(spec.id or ''),trigger=tostring(spec.trigger or 'OnAttackDeclared'),triggerUnitId=__id(spec.triggerUnit),action=action,targetId=__id(spec.target),slot=tostring(spec.slot or ''),position=spec.position,mode=spec.mode=='weapon' and 'weapon' or 'single',budget=spec.budget,duration312=spec.duration or {scope='turn',count=1,phase='start',unitId=__id(unit)}})
end
function Disarm(unit,slot) return __push({kind='disarm312',unitId=__id(unit),slot=tostring(slot or 'primaryWeapon')}) end
function DefineSensor(drone,spec)
 spec=type(spec)=='table' and spec or {};return __push({kind='sensor_define312',unitId=__id(drone),id=tostring(spec.id or 'visual'),range=math.max(0,__num(spec.range)),revealsHidden=spec.revealsHidden==true,ignoreConcealment=spec.ignoreConcealment==true})
end
function ShareSensorDetection(drone,target,ally,spec)
  spec=type(spec)=='table' and spec or {}
  return __push({kind='sensor_share312',unitId=__id(drone),targetId=__id(target),allyId=__id(ally),sensor=tostring(spec.sensor or 'visual'),shots=math.max(1,math.floor(__num(spec.shots,1))),duration312=spec.duration or {scope='turn',count=1,phase='start',unitId=__id(ally)}})
end
function CommandDevice(operator,device,spec)
  spec=type(spec)=='table' and spec or {}
  return __push({kind='device312',unitId=__id(operator),deviceId=__id(device),operation=tostring(spec.operation or 'attack'),targetId=__id(spec.target),slot=tostring(spec.slot or ''),position=spec.position,mode312=spec.mode=='weapon' and 'weapon' or 'single'})
end

function Unit:GetSensorDetection(target,sensor) return ((self.__data.detections312 or {})[tostring(sensor or 'visual')] or {})[__id(target)] end
function Unit:GetPreparedActions() return (self.__data.combat312 or {}).prepared or {} end
function Unit:GetGrapple() return (self.__data.combat312 or {}).grapple end
function Unit:GetOwnTurn() return __num(self.__data.ownTurn312) end
function Unit:GetShieldBlock(slot) return __num(self:GetEquipmentEffectiveStat(slot,'shieldBlock') or (self:GetEquippedItemData(slot) or {}).shieldBlock) end

MODIFIER_PROPERTY_STRENGTH_BONUS = 'strength'
MODIFIER_PROPERTY_DEXTERITY_BONUS = 'dexterity'
MODIFIER_PROPERTY_ENDURANCE_BONUS = 'endurance'
MODIFIER_PROPERTY_INTELLIGENCE_BONUS = 'intelligence'
MODIFIER_PROPERTY_WILL_BONUS = 'will'
MODIFIER_PROPERTY_GLORY_BONUS = 'glory'
MODIFIER_PROPERTY_MAX_HEALTH_BONUS = 'max_hp'
STATE_CANNOT_HEAL = 'cannotHeal'
MODIFIER_PROPERTY_ARMOR_CLASS_BONUS = 'armor_class'
MODIFIER_PROPERTY_DAMAGE_REDUCTION_BONUS = 'defense'
MODIFIER_PROPERTY_INITIATIVE_BONUS = 'initiative_bonus'
MODIFIER_PROPERTY_MOVEMENT_BONUS = 'movement'
MODIFIER_PROPERTY_VISION_BONUS = 'vision'
MODIFIER_PROPERTY_ATTACK_BONUS = 'attack_bonus'
MODIFIER_PROPERTY_DAMAGE_BONUS = 'damage_bonus'

function ModifierEffect(property, value, operation, statRef)
  return { property = tostring(property or ''), value = __num(value), operation = tostring(operation or 'add'), statRef = tostring(statRef or '') }
end
function DeclareFunctions(...) return {...} end
function ApplyModifier(caster, target, spec)
  spec = type(spec) == 'table' and spec or {}
  if type(spec.duration)=='table' and type(spec.duration.unitId)=='table' then spec.duration.unitId=__id(spec.duration.unitId) end
  target = __unit(target)
  if target == nil then error('ApplyModifier: цель не найдена') end
  local effects = {}
  for _, effect in ipairs(spec.effects or spec.functions or {}) do
    if type(effect) == 'table' and tostring(effect.property or effect.target or '') ~= '' then
      effects[#effects + 1] = { property = tostring(effect.property or effect.target), value = __num(effect.value), operation = tostring(effect.operation or effect.op or 'add'), statRef = tostring(effect.statRef or '') }
    end
  end
  if tostring(spec.property or '') ~= '' then effects[#effects + 1] = ModifierEffect(spec.property, spec.value, spec.operation, spec.statRef) end
  return __push({ kind = 'apply_modifier', sourceId = __id(caster), targetId = target:GetId(), modifierId = tostring(spec.id or spec.name or ''), name = tostring(spec.name or spec.id or 'Lua-модификатор'), duration = math.max(1, math.floor(__num(spec.duration, 1))), effects = effects, states322={cannotHeal=type(spec.states)=='table' and spec.states.cannotHeal==true,ignoreInjury=type(spec.states)=='table' and spec.states.ignoreInjury==true,blockHealthRecovery=type(spec.states)=='table' and spec.states.blockHealthRecovery==true}, onTurnStartDamage = math.max(0, __num(spec.onTurnStartDamage)), onTurnStartHeal = math.max(0, __num(spec.onTurnStartHeal)), stacks204=math.max(1,math.floor(__num(spec.stacks,1))), data204=spec.data or {}, duration204=type(spec.duration)=='table' and spec.duration or nil })
end
function RemoveModifier(target, modifierId)
  target = __unit(target)
  if target == nil then error('RemoveModifier: цель не найдена') end
  return __push({ kind = 'remove_modifier', targetId = target:GetId(), modifierId = tostring(modifierId or '') })
end
-- Temporary health is a signed max-HP modifier, not an absorption pool.
function TemporaryHealth(caster,target,amount,spec)
  spec=type(spec)=='table' and spec or {}
  spec.id=spec.id or ('temporary_health:'..tostring(__source:GetId()))
  spec.name=spec.name or 'Временное максимальное здоровье'
  spec.duration=spec.duration or {scope='battle'}
  spec.effects=DeclareFunctions(ModifierEffect(MODIFIER_PROPERTY_MAX_HEALTH_BONUS,amount))
  return ApplyModifier(caster,target,spec)
end
function State_cannotHeal(unit,enabled,spec)
  spec=type(spec)=='table' and spec or {}
  spec.id=spec.id or ('cannot_heal:'..tostring(__source:GetId()))
  if enabled==false then return RemoveModifier(unit,spec.id) end
  spec.name=spec.name or 'Лечение запрещено'
  spec.duration=spec.duration or {scope='battle'}
  spec.states={cannotHeal=true}
  return ApplyModifier(__source:GetCaster(),unit,spec)
end
function Unit:CannotHeal()
  if (self.__data.conditions or {}).cannotHeal then return true end
  for _,m in ipairs(self.__data.modifierData204 or {}) do if (m.states322 or {}).cannotHeal then return true end end
  return false
end
function Unit:CanHeal() return not self:CannotHeal() end
function MoveTo(unit, position)
  unit = __unit(unit)
  if unit == nil or type(position) ~= 'table' then error('MoveTo ожидает юнита и Vector(x, y)') end
  return unit:SetAbsOrigin(position)
end
function MoveBetween(caster, attacker, target, distance)
  return __push({ kind = 'move_between', casterId = __id(caster), attackerId = __id(attacker), targetId = __id(target), distance = __num(distance, 1) })
end
local function __linePoint(value)
  local unit = __unit(value)
  if unit then return unit:GetAbsOrigin() end
  if type(value) == 'table' then return Vector(value.x, value.y) end
  return nil
end
local function __lineAllowed(unit, spec, origin)
  if spec.alive ~= false and not unit:IsAlive() then return false end
  if unit:IsPlayer() and spec.players == false then return false end
  if unit:IsNPC() and spec.npcs == false then return false end
  if not unit:IsPlayer() and not unit:IsNPC() and spec.units ~= true then return false end
  for _, ignored in ipairs(spec.ignore or {}) do if unit:GetId() == __id(ignored) then return false end end
  local relation = tostring(spec.relation or 'any')
  if relation == 'ally' and (origin == nil or not origin:IsAlly(unit)) then return false end
  if relation == 'enemy' and (origin == nil or not origin:IsEnemy(unit)) then return false end
  if relation == 'self' and (origin == nil or origin:GetId() ~= unit:GetId()) then return false end
  return true
end
function FindUnitsInLine(startValue, endValue, spec)
  spec = type(spec) == 'table' and spec or {}
  local a, b = __linePoint(startValue), __linePoint(endValue)
  if a == nil or b == nil then error('FindUnitsInLine ожидает начальную и конечную точку или юнита') end
  local dx, dy = b.x - a.x, b.y - a.y
  local lengthSquared = dx * dx + dy * dy
  if lengthSquared <= 0 then return {} end
  local width = math.max(0, __num(spec.width, 0.55))
  local origin = __unit(spec.origin) or __source:GetCaster()
  local found = {}
  for _, unit in ipairs(__unitOrder) do
    if __lineAllowed(unit, spec, origin) then
      local p = unit:GetAbsOrigin()
      local projection = ((p.x - a.x) * dx + (p.y - a.y) * dy) / lengthSquared
      local inStart = projection > 0
      local inEnd = projection <= 1
      if spec.includeStart == true then inStart = projection >= 0 end
      if spec.includeEnd == false then inEnd = projection < 1 end
      if inStart and inEnd then
        local closestX, closestY = a.x + projection * dx, a.y + projection * dy
        local distance = math.sqrt((p.x - closestX) ^ 2 + (p.y - closestY) ^ 2)
        if distance <= width then found[#found + 1] = { unit = unit, projection = projection, distance = distance } end
      end
    end
  end
  table.sort(found, function(left, right) if left.projection == right.projection then return left.unit:GetId() < right.unit:GetId() end return left.projection < right.projection end)
  local result = {}
  for _, row in ipairs(found) do result[#result + 1] = row.unit end
  return result
end
function FindUnitInLine(startValue, endValue, spec)
  local rows = FindUnitsInLine(startValue, endValue, spec)
  return rows[1]
end
function ShowArea(caster, spec)
  spec = type(spec) == 'table' and spec or {}
  return __push({ kind = 'show_area', casterId = __id(caster), shape = tostring(spec.shape or 'circle'), radius = __num(spec.radius, 1), length = __num(spec.length, spec.radius or 1), width = __num(spec.width, 1), color = tostring(spec.color or '#7df9ff'), centerId = __id(spec.center or caster) })
end
function RequestTargets(spec)
  spec = type(spec) == 'table' and spec or {}
  __requestTargetIndex = (__requestTargetIndex or 0) + 1
  local key = tostring(spec.key or spec.name or ('targets_' .. __requestTargetIndex))
  local supplied = (__input.params or {}).targetRequests or {}
  if type(supplied[key]) == 'table' then
    local result = {}
    for _, id in ipairs(supplied[key]) do local unit = __unit(id); if unit then result[#result + 1] = unit end end
    return result
  end
  __push({ kind = 'request_targets', key = key, originId = __id(spec.origin), radius = __num(spec.radius, 999999), max = math.max(1, math.floor(__num(spec.max, 1))), min = math.max(0, math.floor(__num(spec.min, 1))), relation = tostring(spec.relation or 'any'), players = spec.players ~= false, npcs = spec.npcs ~= false, units = spec.units == true, alive = spec.alive ~= false, includeSelf = spec.includeSelf == true, title = tostring(spec.title or 'Выберите цели') })
  return {}
end
function CreateThinker(caster, spec)
  spec = type(spec) == 'table' and spec or {}
  caster = __unit(caster)
  if caster == nil then error('CreateThinker: создатель не найден') end
  local position = type(spec.position) == 'table' and spec.position or caster:GetAbsOrigin()
  return __push({
    kind = 'create_thinker',
    thinkerId = tostring(spec.id or spec.name or ''),
    name = tostring(spec.name or spec.id or 'Thinker'),
    casterId = caster:GetId(),
    followUnitId = __id(spec.followUnit or spec.follow),
    x = __num(position.x),
    y = __num(position.y),
    radius = math.max(0, __num(spec.radius, 1)),
    durationRounds = type(spec.duration)=='table' and 0 or math.max(0, math.floor(__num(spec.durationRounds or spec.duration, 1))),
    intervalRounds = math.max(1, math.floor(__num(spec.intervalRounds or spec.interval, 1))),
    relation = tostring(spec.relation or 'any'),
    players = spec.players ~= false,
    npcs = spec.npcs ~= false,
    units = spec.units == true,
    alive = spec.alive ~= false,
    includeSelf = spec.includeSelf == true,
    visibleToPlayers = spec.visibleToPlayers ~= false,
    blockSight = spec.blockSight == true,
    allowVision = spec.allowVision == true,
    color = tostring(spec.color or '#7df9ff'),
    shape = tostring(spec.shape or 'circle'), width=__num(spec.width,1), height=__num(spec.height,spec.width or 1), length=__num(spec.length,spec.radius or 1), rotation=__num(spec.rotation), angle=__num(spec.angle,60),
    duration204=type(spec.duration)=='table' and spec.duration or nil, data204=spec.data or {}, events204=spec.events or {}, visualOnly204=spec.visualOnly==true
  })
end
function CreateCoverSegments(caster,spec)
 spec=type(spec)=='table' and spec or {}
 if not __unit(caster) then error('CreateCoverSegments: создатель не найден') end
 return __push({kind='create_cover321',casterId=__id(caster),position=spec.position or caster:GetAbsOrigin(),radius=math.max(0,__num(spec.radius,2)),count=math.max(0,math.min(12,math.floor(__num(spec.count,2)))),name=tostring(spec.name or 'Укрытие'),armorBonus=math.max(0,__num(spec.armorBonus,2)),hardness=math.max(0,__num(spec.hardness,2)),hp=math.max(1,__num(spec.hp,3)),durationRounds=math.max(1,math.floor(__num(spec.durationRounds,2))),color=tostring(spec.color or '#d6ac68')})
end
function DestroyThinker(thinkerId)
  return __push({ kind = 'destroy_thinker', thinkerId = tostring(thinkerId or ''), casterId = __id(__source:GetCaster()) })
end
function CreateVisionZone(caster, spec)
  spec = type(spec) == 'table' and spec or {}
  spec.blockSight = spec.blockSight ~= false
  return CreateThinker(caster, spec)
end
function SetVisionThroughZone(thinkerId, allowed)
  return __push({ kind = 'set_thinker_vision', thinkerId = tostring(thinkerId or ''), allowVision = allowed ~= false })
end
function RemoveVisionZone(thinkerId) return DestroyThinker(thinkerId) end
function RequestNumber(name, label, spec)
  spec = type(spec) == 'table' and spec or {}
  local key = tostring(name or spec.key or 'value')
  local inputs = (__input.params or {}).inputs or {}
  if inputs[key] ~= nil then return __num(inputs[key]) end
  __push({ kind = 'request_number', rollType = spec.rollType, attribute=spec.attribute,purpose=spec.purpose,bonus=spec.bonus,dc=spec.dc, unitId = spec.unit and __id(spec.unit) or nil, name = key, key = key, label = tostring(label or name or 'Значение'), min = spec.min and __num(spec.min) or nil, max = spec.max and __num(spec.max) or nil, default = spec.default and __num(spec.default) or nil, required = spec.required ~= false })
  return spec.default and __num(spec.default) or 0
end
function RequestRoll(name, label, spec)
  spec = type(spec) == 'table' and spec or {}
  spec.rollType = tostring(spec.rollType or 'check')
  return RequestNumber(name, label, spec)
end
function CreateParticle(effectId, spec)
  spec = type(spec) == 'table' and spec or {}
  return __push({ kind = 'particle', effectId = tostring(effectId or 'pulse'), unitId = __id(spec.unit), x = spec.x and __num(spec.x) or nil, y = spec.y and __num(spec.y) or nil, color = tostring(spec.color or '#7df9ff'), duration = math.max(100, __num(spec.duration, 700)) })
end
function EmitSound(soundId, spec)
  spec = type(spec) == 'table' and spec or {}
  return __push({ kind = 'sound', soundId = tostring(soundId or ''), volume = math.max(0, math.min(1, __num(spec.volume, 1))) })
end
function Log(text) return __push({ kind = 'log', text = tostring(text or '') }) end
print = function(...) local rows = {}; for index = 1, select('#', ...) do rows[#rows + 1] = tostring(select(index, ...)) end; Log(table.concat(rows, ' ')) end

local rawParams = __input.params or {}
local params = {
  initiativeBatch = rawParams.initiativeBatch312,
  event = tostring(rawParams.event or ''),
  activeUnit = __unit(rawParams.activeUnitId312), ownTurn = __num(rawParams.ownTurn312),
  rollContext = rawParams.rollContext312 or nil, weaponAction = rawParams.action312 or nil, shot = rawParams.shot312 or nil, cover = rawParams.cover312 or nil, damageStage = rawParams.damageStage312 or nil, explosion = rawParams.explosion312 or nil, deviceCommand = rawParams.deviceCommand312 or nil, preparedAction = rawParams.prepared312 or nil, route = rawParams.route312 or nil,
  attacker = __unit(rawParams.attackerId),
  target = __unit(rawParams.targetId),
  caster = __unit(rawParams.casterId or (__input.source or {}).ownerId),
  targets = {},
  damage = __num(rawParams.damage),
  damageType = tostring(rawParams.damageType or ''),
  attackBonus = __num(rawParams.attackBonus),
  defenseBonus = __num(rawParams.defenseBonus),
  attackRoll = rawParams.attackRoll and __num(rawParams.attackRoll) or nil,
  defenseRoll = rawParams.defenseRoll and __num(rawParams.defenseRoll) or nil,
  attackTotal = rawParams.attackTotal ~= nil and __num(rawParams.attackTotal) or nil,
  defenseTotal = rawParams.defenseTotal ~= nil and __num(rawParams.defenseTotal) or nil,
  attackMargin = rawParams.attackMargin ~= nil and __num(rawParams.attackMargin) or nil,
  hit = rawParams.hit == true,
  critical = rawParams.critical == true,
  position = type(rawParams.position) == 'table' and Vector(rawParams.position.x, rawParams.position.y) or nil,
  point = type(rawParams.position) == 'table' and Vector(rawParams.position.x, rawParams.position.y) or nil,
  toggled = rawParams.toggled == true,
  thinker = rawParams.thinker or nil,
  weapon = rawParams.weapon or {},
  ammo = rawParams.ammo or {},
  ammoSpent = math.max(0, __num(rawParams.ammoSpent)),
  weaponSlot = tostring(rawParams.weaponSlot or ''),
  ability = rawParams.ability or {}
}
params.inputs = rawParams.inputs or {}
params.targetRequests = rawParams.targetRequests or {}
if type(params.thinker) == 'table' and type(params.thinker.position) == 'table' then
  params.thinker.position = Vector(params.thinker.position.x, params.thinker.position.y)
end
function params:GetInput(name, fallback)
  local value = self.inputs[tostring(name or '')]
  if value == nil then return fallback end
  return __num(value, fallback or 0)
end
function params:GetTargets(name)
  local result = {}
  for _, id in ipairs(self.targetRequests[tostring(name or '')] or {}) do local value = __unit(id); if value then result[#result + 1] = value end end
  return result
end
for _, id in ipairs(rawParams.targetIds or {}) do local value = __unit(id); if value then params.targets[#params.targets + 1] = value end end
__SCRIPT_SOURCE = __source
__SCRIPT_PARAMS = params
function __resetCommands() __commands = {} end
function __getCommands() return __commands end


-- v204: common queries, planned local writes, resources and typed interactive requests.
local function __plain204(value, depth)
  depth = depth or 0
  if depth > 12 then error('Lua data: превышена глубина') end
  if type(value)=='table' then
    if value.__unitId then return value.__unitId end
    local out={}
    for k,v in pairs(value) do
      if type(k)~='string' and type(k)~='number' then error('Lua data: неверный ключ') end
      if k=='__proto__' or k=='constructor' or k=='prototype' then error('Lua data: запрещённый ключ') end
      out[k]=__plain204(v,depth+1)
    end
    return out
  end
  if type(value)=='function' or type(value)=='userdata' or type(value)=='thread' then error('Lua data: нужны сохраняемые значения') end
  return value
end
local function __resourceKey204(key, source)
  key=tostring(key or '')
  if key=='' or #key>160 or key=='__proto__' or key=='constructor' or key=='prototype' then error('Некорректный ключ ресурса') end
  return source and (tostring(source)..'/'..key) or key
end
local function __resource204(unit,key)
  unit=__unit(unit);if not unit then error('Ресурс: юнит не найден') end
  unit.__data.resources204=unit.__data.resources204 or {}
  return unit.__data.resources204[tostring(key)]
end
function Unit:GetResource(key, source) local r=__resource204(self,__resourceKey204(key,source));return r and __num(r.value) or 0 end
function Unit:GetResourceMax(key, source) local r=__resource204(self,__resourceKey204(key,source));return r and __num(r.max) or 0 end
function Unit:HasResource(key,amount,source) return self:GetResource(key,source)>=__num(amount,1) end
function DefineResource(unit,key,spec)
  spec=type(spec)=='table' and spec or {};local reset=tostring(spec.reset or 'battle')
  if not ({turn=true,round=true,battle=true,scene=true,manual=true})[reset] then error('Неизвестная область сброса ресурса') end
  return __push({kind='define_resource204',unitId=__id(unit),key=__resourceKey204(key,spec.source),max=math.max(0,__num(spec.max,1)),initial=spec.initial and math.max(0,__num(spec.initial)) or nil,reset=reset})
end
function SpendResource(unit,key,amount,source) return __push({kind='spend_resource204',unitId=__id(unit),key=__resourceKey204(key,source),amount=math.max(0,__num(amount,1))}) end
function RestoreResource(unit,key,amount,source) return __push({kind='restore_resource204',unitId=__id(unit),key=__resourceKey204(key,source),amount=amount and math.max(0,__num(amount)) or nil}) end
function Unit:DefineResource(key,spec) return DefineResource(self,key,spec) end
function Unit:SpendResource(key,amount,source) return SpendResource(self,key,amount,source) end
function Unit:RestoreResource(key,amount,source) return RestoreResource(self,key,amount,source) end
function Source:GetResource(key) return self:GetCaster():GetResource(key,self:GetKind()..':'..self:GetId()) end
function Source:HasResource(key,amount) return self:GetResource(key)>=__num(amount,1) end
function Source:DefineResource(key,spec) spec=type(spec)=='table' and spec or {};spec.source=self:GetKind()..':'..self:GetId();return DefineResource(self:GetCaster(),key,spec) end
function Source:SpendResource(key,amount) return SpendResource(self:GetCaster(),key,amount,self:GetKind()..':'..self:GetId()) end
function Source:RestoreResource(key,amount) return RestoreResource(self:GetCaster(),key,amount,self:GetKind()..':'..self:GetId()) end
function Source:GetData(key,fallback) local values=(self.__data.state204 or {});local v=values[tostring(key)];if v==nil then return fallback end;return v end
function Source:SetData(key,value) return __push({kind='source_data204',unitId=__id(self:GetCaster()),source=self:GetKind()..':'..self:GetId(),key=tostring(key),value=__plain204(value)}) end
function GetUnit(id) return __unit(id) end
local Object={};Object.__index=Object
function Object:GetId() return tostring(self.__data.id) end
function Object:GetName() return tostring(self.__data.name or self.__data.id) end
function Object:GetAbsOrigin() return Vector(self.__data.x,self.__data.y) end
function GetObject(id)
  if __unit(id) then return __unit(id) end
  for _,row in ipairs(__input.objects204 or {}) do if tostring(row.id)==tostring(id) then return setmetatable({__data=row},Object) end end
  return nil
end
local function __point204(value)
  if type(value)=='table' and value.GetAbsOrigin then return value:GetAbsOrigin() end
  if type(value)=='table' and value.x~=nil and value.y~=nil then return Vector(value.x,value.y) end
  local u=__unit(value);return u and u:GetAbsOrigin() or nil
end
local function __geometry204(kind,a,b,spec)
  local p,q=__point204(a),__point204(b);if not p or not q then return nil end
  spec=type(spec)=='table' and spec or {}
  local key=kind..':'..(type(a)=='table' and a.GetId and a:GetId() or '')..':'..p.x..':'..p.y..':'..(type(b)=='table' and b.GetId and b:GetId() or '')..':'..q.x..':'..q.y..':'..tostring(spec.mode or '')
  local supplied=(__input.params or {}).geometry204 or {}
  if supplied[key]~=nil then return supplied[key] end
  __push({kind='query_geometry204',key=key,query=kind,a={x=p.x,y=p.y,id=type(a)=='table' and a.GetId and a:GetId() or ''},b={x=q.x,y=q.y,id=type(b)=='table' and b.GetId and b:GetId() or ''},mode=tostring(spec.mode or '')})
  return nil
end
function DistanceBetween(a,b,spec)
  local u,v=__unit(a),__unit(b)
  if u and v and not (spec and spec.mode=='center') then return __num((u.__data.distances or {})[v:GetId()],999999) end
  return __geometry204('distance',a,b,spec) or 999999
end
function Unit:DistanceTo(other,spec) return DistanceBetween(self,other,spec) end
function Object:DistanceTo(other,spec) return DistanceBetween(self,other,spec) end
function GetUnits() return __unitOrder end
function FindUnits(spec)
  spec=type(spec)=='table' and spec or {};local p=__point204(spec.position or spec.origin or __source:GetCaster());if not p then return {} end
  local shape=tostring(spec.shape or 'circle');local key='area:'..shape..':'..p.x..':'..p.y..':'..tostring(spec.radius)..':'..tostring(spec.width)..':'..tostring(spec.height)..':'..tostring(spec.length)..':'..tostring(spec.rotation)..':'..tostring(spec.angle)
  local supplied=(__input.params or {}).geometry204 or {};local rows=supplied[key]
  if rows==nil then local row=__plain204(spec);row.x=p.x;row.y=p.y;__push({kind='query_geometry204',query='area',key=key,area=row});return {} end
  local out={};for _,id in ipairs(rows) do local u=GetUnit(id);if u then out[#out+1]=u end end;return out
end
function Unit:HasLineOfSight(other) return __geometry204('sight',self,other)==true end
function Unit:HasLineOfFire(other) return __geometry204('fire',self,other)==true end
function Unit:CanSee(other) return __geometry204('visible',self,other)==true end
function Unit:CanReach(other) return __geometry204('reachable',self,other)==true end
function Unit:CanAttack(other) return __geometry204('attack',self,other)==true end
function Unit:IsAdjacent(other) return self:DistanceTo(other)<=1 end
function Unit:HasItemTag(tag,minimum)
  local count=0;for _,row in ipairs(self:GetInventory()) do if __contains(row.tags,tag) then count=count+math.max(0,__num(row.qty)) end end
  return count>=__num(minimum,1)
end
function Unit:HasEquippedTag(tag,slot)
  for _,row in ipairs(self:GetEquippedItems()) do if (slot==nil or tostring(row.slot)==tostring(slot)) and __contains(row.tags,tag) then return true end end
  return false
end
function Unit:GetModifiers() return self.__data.modifierData204 or {} end
function Unit:GetModifier(id)
  for _,row in ipairs(self:GetModifiers()) do if tostring(row.id)==tostring(id) then return row end end
  return nil
end
function Unit:GetModifierStacks(id) local row=self:GetModifier(id);return row and __num(row.stacks204,1) or 0 end
function Unit:GetModifierRemaining(id) local row=self:GetModifier(id);return row and __num(row.duration204 and row.duration204.remaining or row.remainingTurns) or 0 end
-- Compatibility for old cards: the self-preservation mechanic has been removed.
function Unit:IsShaken() return false end
function Unit:IsPanicked() return false end
function Unit:GetConditions() return self.__data.conditions or {} end
function Unit:CanAct() return self:IsAlive() and not self:IsUnconscious() and not self:IsStunned() and not self:IsDying() and self.__data.withdrawn204~=true end
function Unit:GetOperator() return GetUnit(self.__data.operatorId204) end
function Unit:GetReactionDebt() return math.max(0,__num(self.__data.reactionDebt204)) end
local __spendReactionBefore204=SpendReaction
function SpendReaction(unit,spec)
  spec=type(spec)=='table' and spec or {}
  if spec.future==true then return __push({kind='reaction_debt204',unitId=__id(unit),amount=math.max(1,math.floor(__num(spec.amount,1)))}) end
  return __spendReactionBefore204(unit)
end
function Unit:SpendAction() return SpendAction(self) end
function Unit:RestoreAction() return RestoreAction(self) end
function Unit:SpendReaction(spec) return SpendReaction(self,spec) end
function Unit:RestoreReaction() return RestoreReaction(self) end
function Unit:SpendMovement(amount) return SpendMovement(self,amount) end
function Unit:RestoreMovement(amount) return RestoreMovement(self,amount) end
local function __answer204(kind,key,spec)
  key=tostring(key or '');if key=='' then error('У запроса нужен устойчивый ключ') end
  local supplied=(__input.params or {}).answers204 or {}
  if supplied[key]~=nil then return supplied[key] end
  local row=__plain204(spec or {});row.kind=kind;row.key=key;__push(row);return nil
end
function RequestChoice(key,spec) return __answer204('request_choice204',key,spec) end
function RequestCheck(key,spec)
 spec=type(spec)=='table' and spec or {};local row={};for k,v in pairs(spec) do if k~='unit' and k~='opponent' then row[k]=v end end;row.unitId=__id(spec.unit or __source:GetCaster());row.opponentId=__id(spec.opponent);return __answer204('request_check204',key,row)
end
function RequestConfirm(key,spec) return __answer204('request_confirm204',key,spec) end
function RequestChecklist(key,spec) return __answer204('request_checklist204',key,spec) end
function RequestPoint(key,spec) local answer=__answer204('request_point204',key,spec);return type(answer)=='table' and Vector(answer.x,answer.y) or nil end
function ShowReminder(key,text) return __answer204('request_confirm204',key,{title='Напоминание',text=tostring(text or ''),reminder=true}) end
function CancelEvent(reason) if not ({BeforeRoll=true,AfterRoll=true,OnActionDeclared=true,OnAttackDeclared=true,BeforeAttackRoll=true,AfterAttackRoll=true,BeforeAttackStart=true,BeforeDamage=true,OnMoveStart=true,BeforeMoveStep=true,AfterArmor=true,AfterShieldBlock=true})[tostring((__input.params or {}).event)] then error('CancelEvent разрешён только до применения результата') end;return __push({kind='cancel_event204',reason=tostring(reason or 'Событие отменено скриптом')}) end
params.eventId=tostring(rawParams.eventId204 or '')
params.parentEventId=tostring(rawParams.parentEventId204 or '')
params.unit=__unit(rawParams.unitId204)
params.rollType=tostring(rawParams.rollType225 or '')
params.roll=rawParams.roll225
params.rollingUnit=__unit(rawParams.rollingUnitId225)
params.condition=tostring(rawParams.condition225 or '')
params.enabled=rawParams.enabled225
params.action=tostring(rawParams.action204 or '')
params.movementKind=tostring(rawParams.movementKind204 or '')
params.movementSource=__unit(rawParams.movementSourceId323)
params.oldPosition=rawParams.oldPosition204
params.newPosition=rawParams.newPosition204
params.hpLost=__num(rawParams.hpLost204)
params.rawDamage=__num(rawParams.rawDamage204)
params.absorbed=__num(rawParams.absorbed204)
params.reason=tostring(rawParams.reason204 or '')
params.scene=__input.session204 or {}
function params:Cancel(reason) return CancelEvent(reason) end
if params.thinker then
  function params.thinker:GetData(key,fallback) local v=(self.data or {})[tostring(key)];if v==nil then return fallback end;return v end
  function params.thinker:GetUnits() local out={};for _,id in ipairs(self.unitIds or {}) do local unit=GetUnit(id);if unit then out[#out+1]=unit end end;return out end
  function params.thinker:SetData(key,value) return __push({kind='thinker_data204',thinkerId=self.runtimeId,key=tostring(key),value=__plain204(value)}) end
  function params.thinker:Destroy() return __push({kind='destroy_thinker',thinkerId=self.runtimeId,casterId=__id(__source:GetCaster())}) end
end
local __setOriginBefore204=Unit.SetAbsOrigin
function Unit:SetAbsOrigin(position,spec)
  if type(position)~='table' then error('SetAbsOrigin ожидает Vector') end
  spec=type(spec)=='table' and spec or {}
  return __push({kind='move_to',unitId=self:GetId(),x=__num(position.x),y=__num(position.y),movementKind204=tostring(spec.kind or 'placement'),checkCollision204=spec.checkCollision~=false})
end
local __getHealthBefore204=Unit.GetHealth
function Unit:GetHealth()
  if self.__data.pendingHealth204 then error('HP изменяется отложенной командой: читайте подтверждённое HP в OnDamageApplied/OnHealApplied') end
  return __getHealthBefore204(self)
end
local __pushBefore204=__push
__push=function(row)
  if __equipmentCalculating311 then error('Equipment hooks: команды и запросы ДМа запрещены') end
  if __readOnly204 and row.kind~='query_geometry204' then error('Условия Can... не могут изменять бой или запрашивать решение ДМа') end
  if row.data204 then row.data204=__plain204(row.data204) end
  if row.duration204 then row.duration204=__plain204(row.duration204) end
  if row.events204 then row.events204=__plain204(row.events204) end
  local source = __input.source or {}
  local p = __input.params or {}
  local owner = __unit(source.ownerId)
  if p.eventId204 and p.eventId204 ~= '' and owner then
    local key=p.eventId204..':'..tostring(source.kind or '')..':'..tostring(source.id or '')..':'..tostring(p.event or '')..':'..tostring((p.rollContext312 or {}).id or '')..':'..tostring(#__commands)
    if (((owner.__data.combat312 or {}).receipts or {})[key]) then return __pushBefore204(row) end
  end
  local u=__unit(row.unitId or row.targetId)
  local strict=(__input.source or {}).costMode204=='scripted'
  if u then
    local d=u.__data
    if row.kind=='spend_action' then if strict and not d.actionAvailable then error('Действие недоступно') end;d.actionAvailable=false
    elseif row.kind=='restore_action' then d.actionAvailable=true
    elseif row.kind=='spend_reaction' then if strict and not d.reactionAvailable then error('Реакция недоступна') end;local pool=(d.resources204 or {}).reaction;if pool then pool.value=math.max(0,pool.value-1);d.reactionAvailable=pool.value>0 else d.reactionAvailable=false end
    elseif row.kind=='restore_reaction' then d.reactionAvailable=true;local pool=(d.resources204 or {}).reaction;if pool then pool.value=pool.max end
    elseif row.kind=='reaction_debt204' then d.reactionDebt204=__num(d.reactionDebt204)+row.amount
    elseif row.kind=='spend_movement' then if strict and __num(d.movementRemaining)<row.amount then error('Недостаточно движения') end;d.movementSpent=__num(d.movementSpent)+row.amount;d.movementRemaining=math.max(0,__num(d.movementRemaining)-row.amount)
    elseif row.kind=='restore_movement' then local amount=row.all and __num(d.movementSpent) or math.min(row.amount,__num(d.movementSpent));d.movementSpent=__num(d.movementSpent)-amount;d.movementRemaining=__num(d.movementRemaining)+amount
    elseif row.kind=='set_movement_mode' then d.movementMode=row.mode
    elseif row.kind=='spend_charges' or row.kind=='damage_item' or row.kind=='break_item' then local item=u:GetEquippedItemData(row.slot);if item then if row.kind=='spend_charges' then item.charges=math.max(0,__num(item.charges)-row.amount) elseif row.kind=='damage_item' then item.durability=math.max(0,__num(item.durability)-row.amount);item.broken=__num(item.durabilityMax)>0 and item.durability<=0 else item.durability=0;item.broken=true end end
    elseif row.kind=='set_condition' then d.conditions=d.conditions or {};d.conditions[row.name]=row.enabled
    elseif row.kind=='move_to' and row.movementKind204~='forced' then d.x=row.x;d.y=row.y;for _,other in ipairs(__unitOrder) do other.__data.distances={} end
    elseif row.kind=='move_to' or row.kind=='displace323' or row.kind=='route312' then d.pendingPosition323=true
    elseif row.kind=='damage' or row.kind=='heal' then d.pendingHealth204=true
    elseif row.kind=='define_resource204' then d.resources204=d.resources204 or {};local initial=math.min(row.max,row.initial or row.max);local old=d.resources204[row.key];d.resources204[row.key]={max=row.max,value=old and math.min(old.value,row.max) or initial,reset=row.reset};if row.key=='reaction' then d.reactionAvailable=d.reactionEligible204~=false and d.resources204[row.key].value>0 end
    elseif row.kind=='spend_resource204' then local r=__resource204(u,row.key);if not r or __num(r.value)<row.amount then error('Недостаточно ресурса: '..row.key) end;r.value=r.value-row.amount
    elseif row.kind=='restore_resource204' then local r=__resource204(u,row.key);if not r then error('Ресурс не определён: '..row.key) end;r.value=math.min(r.max,row.amount and r.value+row.amount or r.max)
    elseif row.kind=='apply_modifier' then d.modifierData204=d.modifierData204 or {};d.modifiers=d.modifiers or {};local replaced=false;for i,m in ipairs(d.modifierData204) do if m.id==row.modifierId then d.modifierData204[i]={id=row.modifierId,stacks204=row.stacks204,remainingTurns=row.duration,data204=row.data204,states322=row.states322};replaced=true end end;if not replaced then d.modifierData204[#d.modifierData204+1]={id=row.modifierId,stacks204=row.stacks204,remainingTurns=row.duration,data204=row.data204,states322=row.states322};d.modifiers[#d.modifiers+1]=row.modifierId end
    elseif row.kind=='remove_modifier' then for i=#(d.modifierData204 or {}),1,-1 do if d.modifierData204[i].id==row.modifierId then table.remove(d.modifierData204,i) end end;for i=#(d.modifiers or {}),1,-1 do if d.modifiers[i]==row.modifierId then table.remove(d.modifiers,i) end end
    end
  end
  if row.kind=='source_data204' then __source.__data.state204=__source.__data.state204 or {};__source.__data.state204[row.key]=row.value end
  if row.kind=='thinker_data204' and params.thinker then params.thinker.data=params.thinker.data or {};params.thinker.data[row.key]=row.value end
  return __pushBefore204(row)
end

-- User scripts have no operating-system, filesystem, module-loader or debugger access.
os = nil
io = nil
debug = nil
package = nil
require = nil
dofile = nil
loadfile = nil
load = nil
collectgarbage = nil
math.random = nil
math.randomseed = nil
`;

const EQUIPMENT_RESOLVER311 = String.raw`
local function clone(value)
  if type(value) ~= 'table' then return value end
  local result = {}; for key, item in pairs(value) do result[key] = clone(item) end; return result
end
local function valid(value)
  return type(value) == 'number' and value == value and value ~= math.huge and value ~= -math.huge
end
local function intercept(hook, item, fields, initial)
  local value = initial
  for _, entry in ipairs(__equipmentScripts311) do
    if tostring(entry.source.ownerId) == tostring(item.unitId) then
      local fn = rawget(entry.env, hook)
      if type(fn) == 'function' then
        local p = {}
        for key, value in pairs(__SCRIPT_PARAMS) do p[key] = value end
        for key, value in pairs(fields) do p[key] = clone(value) end
        p.unit = nil
        for _, unit in ipairs(GetUnits()) do if unit:GetId() == tostring(item.unitId) then p.unit = unit; break end end
        p.caster = p.unit; p.slot = item.slot; p.itemId = item.itemId; p.instanceId = item.instanceId
        p.equipment = clone(item); p.originalValue = initial; p.value = value
        p.event = __SCRIPT_PARAMS.event
        local source = setmetatable({__data = entry.source}, getmetatable(__SCRIPT_SOURCE))
        local can = rawget(entry.env, 'Can' .. hook)
        if type(can) ~= 'function' or can(source, p) ~= false then
          local nextValue = fn(source, p)
          if hook=='ModifyCalculatedStat' and type(nextValue)=='table' then if nextValue.value~=nil then nextValue=nextValue.value else nextValue=value+(nextValue.add or 0) end end
          if nextValue ~= nil then value = nextValue end
          if hook == 'BeforeAberrationApply' then
            if value ~= false and not valid(value) then error('BeforeAberrationApply: ожидается число, false или nil') end
          elseif fields.stat == 'damage' then
            if not valid(value) and not (type(value) == 'string' and #value > 0 and #value <= 128) then error(hook .. ': ожидается число или формула до 128 символов') end
          elseif type(initial) == 'number' then
            if not valid(value) then error(hook .. ': ожидается конечное число') end
          elseif type(value) ~= 'string' or #value > 128 then error(hook .. ': ожидается формула до 128 символов') end
        end
      end
    end
  end
  return value
end
__statResults312 = {}
for _, raw in ipairs(__statItems312 or {}) do
  local item=clone(raw)
  local fields={stat=item.stat,stage='before_injury',injuryDegree=item.injuryDegree,restrictions=item.restrictions,equipmentContributions=item.equipmentContributions,uninjuredValue=item.value}
  local before=intercept('ModifyCalculatedStat',item,fields,item.value)
  local degree=item.injuryDegree or 0
  local injured=before
  if degree==1 then injured=math.max(0,before-1) elseif degree==2 then injured=math.max(0,before-2) elseif degree==3 then injured=math.ceil(before/2) elseif degree==4 then injured=math.floor(before/2) elseif degree>=5 then injured=before>0 and 1 or 0 end
  fields.stage='after_injury';fields.uninjuredValue=before;fields.injuredValue=injured
  local after=intercept('ModifyCalculatedStat',item,fields,injured)
  fields.stage='after_numeric'
  local final=intercept('ModifyCalculatedStat',item,fields,after)
  __statResults312[#__statResults312+1]={unitId=item.unitId,stat=item.stat,beforeInjury=math.max(0,before),afterInjury=math.max(0,after),final=math.max(0,final)}
end
__equipmentResult311 = {}
for _, raw in ipairs(__equipmentItems311 or {}) do
  local item = clone(raw)
  local stats = clone(item.baseStats)
  for _, stat in ipairs(item.statOrder) do
    stats[stat] = intercept('ModifyEquipmentBaseStat', item, {stat=stat, stage='base'}, stats[stat])
  end
  item.modifiedBaseStats = clone(stats)
  item.appliedAberrations = {}
  for _, enhancement in ipairs(item.enhancements) do
    local value = enhancement.value
    if enhancement.kind == 'aberration' then
      value = intercept('BeforeAberrationApply', item, {effectId=enhancement.id, effect=clone(enhancement.effect), stat=enhancement.stat, stage='aberration'}, value)
      if value ~= false then
        if not enhancement.stat and value ~= enhancement.value then error('Числовое изменение этой аберрации не поддерживается; верните false для отключения') end
        local applied = clone(enhancement.effect); applied.id = enhancement.id; applied.value = value
        item.appliedAberrations[#item.appliedAberrations + 1] = applied
      end
    end
    if value ~= false and enhancement.stat and enhancement.applies ~= false then
      local key = enhancement.stat
      stats[key] = enhancement.op == 'set' and value or stats[key] + value
    end
  end
  -- A fixed damage expression can absorb numeric item bonuses. Dice expressions stay separate.
  if type(stats.damage) == 'number' then stats.damage = stats.damage + stats.damageBonus; stats.damageBonus = 0 end
  for _, stat in ipairs(item.statOrder) do
    item.effectiveStats = clone(stats)
    stats[stat] = intercept('ModifyEquipmentEffectiveStat', item, {stat=stat, stage='effective'}, stats[stat])
  end
  if item.broken then
    stats.armorClass = 0; stats.absorption = 0; stats.shieldBlock = 0
    if item.itemType ~= 'armor' then stats.damage = 0; stats.damageBonus = 0 end
  end
  item.effectiveStats = stats
  item.enhancements = nil; item.statOrder = nil
  __equipmentResult311[#__equipmentResult311 + 1] = item
end
`;

// A batch shares the serialized scene, but each check runs in a new engine.
async function runReactionChecks(payload) {
  const {checks,hook,input}=payload;
  if (!Array.isArray(checks) || checks.length < 2 || checks.length > 4) {
    throw Error('Lua: пакет должен содержать от 2 до 4 проверок');
  }
  if (!SUPPORTED_HOOKS.includes(hook)) throw Error(`Неподдерживаемый hook: ${hook}`);
  const sharedInput = toLuaLiteral({units:input?.units,objects204:input?.objects204}).slice(1,-1);
  const checksResult = [];
  for (const check of checks) {
    const {source,params,session204}=check?.input || {};
    try {
      checksResult.push(await run({mode:'check',hook,script:check?.script,input:{session204,source,params}},sharedInput));
    } catch (error) {
      checksResult.push({ok:false,message:String(error?.message || error)});
    }
  }
  return {ok:true,checksResult};
}

async function run(payload = {}, sharedInput = '') {
  if (payload.mode === 'check-batch') return runReactionChecks(payload);
  const script = String(payload.script || '');
  const hook = String(payload.hook || '');
  const mode = ['validate', 'check', 'execute', 'metadata', 'equipment'].includes(payload.mode) ? payload.mode : 'execute';
  if (script.length > 80000) throw new Error('Lua-скрипт превышает лимит 80 000 символов');
  if (hook && !SUPPORTED_HOOKS.includes(hook)) throw new Error(`Неподдерживаемый hook: ${hook}`);

  factory331 ||= new LuaFactory();
  const lua = await factory331.createEngine().catch(error=>{factory331=null;throw error;});
  try {
    let input = payload.input || {};
    let equipmentItems = [], statItems = [];
    if (mode === 'equipment') {
      // The resolver consumes these lists separately. They do not need to be
      // serialized as part of the shared Lua input as well.
      ({equipmentItems311:equipmentItems=[],statItems312:statItems=[],...input} = input);
    }
    const inputLiteral = toLuaLiteral(input);
    // Keep the shared fields at the same nesting depth as a single request.
    const prelude = PRELUDE.replace('__INPUT_PLACEHOLDER__',()=>sharedInput
      ? `{${sharedInput},${inputLiteral.slice(1,-1)}}` : inputLiteral);
    await lua.doString(prelude);
    if (mode === 'equipment') {
      const sources = payload.equipmentSources || [];
      if (!Array.isArray(sources) || sources.length > 128) throw Error('Equipment: лимит источников 128');
      await lua.doString('__equipmentCalculating311 = true; __equipmentScripts311 = {}; __equipmentItems311 = '+toLuaLiteral(equipmentItems || [])+'; __statItems312 = '+toLuaLiteral(statItems || []));
      for (const source of sources) {
        if (String(source.script || '').length > 80000) throw Error('Equipment: скрипт превышает лимит');
        // Each source has its own globals; scripts cannot overwrite another source's hooks.
        await lua.doString(`do
          local env = setmetatable({}, {__index = _G}); env._G = env
          local function script() local _ENV = env
          ${String(source.script || '')}
          end
          script()
          __equipmentScripts311[#__equipmentScripts311 + 1] = {env = env, source = ${toLuaLiteral(source.source || {})}}
        end`);
      }
      await lua.doString(EQUIPMENT_RESOLVER311);
      const items = lua.global.get('__equipmentResult311');
      const stats=lua.global.get('__statResults312');
      return {ok:true, equipment: Array.isArray(items) ? items : [], calculatedStats:Array.isArray(stats)?stats:[]};
    }
    await lua.doString(script || '-- empty');
    lua.global.set('__hookName', hook);
    lua.global.set('__mode', mode);
    lua.global.set('__supportedHooks', SUPPORTED_HOOKS);
    await lua.doString(String.raw`
      local hookNames = {}
      for _, name in ipairs(__supportedHooks) do
        if type(_G[name]) == 'function' then hookNames[#hookNames + 1] = name end
      end
      local hasHook = __hookName ~= '' and type(_G[__hookName]) == 'function'
      local eligible = hasHook
      local returnValue = nil
      local metadata = {}
      __resetCommands()
      local resolved, executionError = pcall(function()
      if __mode == 'metadata' then
        local getters = { 'GetCostMode', 'GetEventScope', 'GetBehavior', 'GetCastRange', 'GetAOERadius', 'GetThinkerDuration', 'GetThinkerInterval' }
        for _, getterName in ipairs(getters) do
          if type(_G[getterName]) == 'function' then metadata[getterName] = _G[getterName](__SCRIPT_SOURCE, __SCRIPT_PARAMS) end
        end
      end
      if (__mode == 'check' or __mode == 'execute') and hasHook then
        local canName = 'Can' .. __hookName
        if type(_G[canName]) == 'function' then __readOnly204 = true; eligible = _G[canName](__SCRIPT_SOURCE, __SCRIPT_PARAMS) ~= false; __readOnly204 = false end
      end
      if __mode == 'execute' and hasHook and eligible then returnValue = _G[__hookName](__SCRIPT_SOURCE, __SCRIPT_PARAMS) end
      end)
      local commands = __getCommands()
      if not resolved then
        -- The first pass may not yet have a target/point or geometric answer.
        -- Return only unresolved requests. Never commit provisional costs/effects.
        local pending = {}
        if __mode == 'execute' or __mode == 'check' then
          for _, row in ipairs(commands) do
            if row.kind == 'query_geometry204' or row.kind == 'request_targets' or row.kind == 'request_number'
              or string.match(row.kind or '', '^request_.*204$') then pending[#pending + 1] = row end
          end
        end
        if #pending == 0 then error(executionError) end
        commands = pending; eligible = true
      end
      __RESULT = { ok = true, hasHook = hasHook, eligible = eligible, hooks = hookNames, commands = commands, returnValue = returnValue, metadata = metadata, pending323 = not resolved }
    `);
    const result = lua.global.get('__RESULT') || { ok: true };
    result.hooks = Array.isArray(result.hooks) ? result.hooks : [];
    result.commands = Array.isArray(result.commands) ? result.commands : [];
    return result;
  } finally {
    lua.global.close();
  }
}

parentPort.on('message', payload => {
  sequence331=sequence331.catch(()=>{}).then(()=>run(payload)).then(result => parentPort.postMessage({ ok: true, result })).catch(error => {
    parentPort.postMessage({ ok: false, message: String(error?.message || error), stack: String(error?.stack || '') });
  });
});
