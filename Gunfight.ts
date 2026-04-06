////////////////
//// RULES ////
//////////////

/*
1. 2 player limit (1v1)
2. Spawn with random loadout
3. Show Loadout during pregame
4. Max health 100
5. No health regen
6. P1 Dies = P2 wins round
7. Timer Runs out = player with most health remaining wins
8. Last 10 seconds = Capture point spawns
9. Player captures capture point = win
10. First to 6
*/
const VERSION = [0, 0, 1];

enum CaptureState {
    Idle,
    Capturing,
    Contested,
    Victory
}

let initialPlayerCount: number = 0;
let combatCountdownStarted = false;
let combatStartDelayRemaining = 10;

let team1Score: number = 0;
let team2Score: number = 0;
let roundNum: number = 0;

let attackingTeam: mod.Team = mod.GetTeam(1);
let defendingTeam: mod.Team = mod.GetTeam(2);
let intermissionTimeRemaining:number = 0;
let messageTime: number = 0;
let roundTimeRemaining = 0;

let roundEnded: boolean = false;
let gameOver = false;
let roundStarted: boolean = false;
let combatStarted = false;
let isInIntermission = false;

let weaponPackages: mod.WeaponPackage[] = [];

let CaptureProgress = 0;

var CaptureM: CaptureManager;
let HasBeenCaptured = false;

let CurrentCaptureState: CaptureState = CaptureState.Idle;

// Consts
const maxRoundTime = 50;
const maxRounds = 10;
const roundEndBuffer: number = 10;
const intermissionLength: number = 10;
const tickRate: number = .016;
const captureTime: number = 5;

const attackersHQID: number = 1;
const defendersHQID: number = 2;


const messageRemainTime: number = 5;
const minimumInitialPlayerCount: number = 2;

let attackersHQ: mod.HQ = mod.GetHQ(attackersHQID);
let defendersHQ: mod.HQ = mod.GetHQ(defendersHQID);

const INSTANT_START: boolean = false;
const AIBackfill = true;

// SFX
const AlarmSFX = mod.RuntimeSpawn_Common.SFX_Alarm;


// Colors
const BLACKCOLOR: number[] = [1, 1, 1];
const REDCOLOR: number[] = [1, 0, 0];
const BLUECOLOR: number[] = [0, 0, 1];
const WHITECOLOR: number[] = [0, 0, 0];
const GREENCOLOR: number[] = [0, 1, 0];

//#region Game Mode
export async function OnGameModeStarted()
{
    mod.SetSpawnMode(mod.SpawnModes.AutoSpawn)
    gameOver = false;
    CaptureM = new CaptureManager();
    await mod.Wait(1);   
    CapturePoint.Init();
    CapturePoint.Deactivate();

    if (!INSTANT_START) {
    // wait for required number of players to join the game.
        while (initialPlayerCount < minimumInitialPlayerCount) 
        {
            await mod.Wait(1);
            console.log("initial player count is ", initialPlayerCount);
        }
    }
    await CombatCountdown();
    SetupRound();
    ThrottledUpdate();
    Update();
}

export function OnGameModeEnding(): void {
    HideAllMessageUI();
    CleanUp();
}

async function Update()
{
    while(true)
    {
        await mod.Wait(tickRate);
        if(roundStarted && roundEnded == false)
        {
            if(roundTimeRemaining <= 10)
            {
                CapturePoint.ActivateCapturePoint();
            }
        }
    }
}

async function ThrottledUpdate() {
    while (true) {
        if (!gameOver) {
            if (roundStarted && !roundEnded) 
            {
                if(!CaptureM.IsBeingCaptured)
                {
                    roundTimeRemaining--;
                    if (roundTimeRemaining <= 0) 
                    {
                        EndRound(GetTeamWithMostHealth());
                    }
                }
            }
            else 
            {
                intermissionTimeRemaining--;
            }

            UpdateMessages();

            GFPlayer.playerInstances.forEach(player => 
            {
                if (player && mod.GetObjId(player) >= 0) 
                {
                    if (!gameOver)
                    {
                        UpdateScoreUI(player);
                    }
                }
            });
        }
        await mod.Wait(1);
    }
}

async function SetupRound()
  {
    CaptureM.ResetCapturePoint();
    CapturePoint.Deactivate();
    
    //export function DisplayHighlightedWorldLogMessage(message: Message): void;
    roundEnded = false;
    isInIntermission = true;
    let loadoutSwitch: boolean = roundNum % 2 == 0;
    let attackers: mod.Player[] = [];
    let defenders: mod.Player[] = [];
    let attackingTeamID: number = mod.GetObjId(attackingTeam);
    let defendingTeamID: number = mod.GetObjId(defendingTeam);
    
    if(loadoutSwitch || roundNum == 0)
    {
        Loadout.ResetLoadout();
        Loadout.Init();
        await Loadout.SwitchLoadout();
    }

    for(const player of GFPlayer.playerInstances)
    {
        let teamID = mod.GetObjId(mod.GetTeam(player));
        let gfPlayer = GFPlayer.get(player);
        let isAI = mod.GetSoldierState(player, mod.SoldierStateBool.IsAISoldier);

        if(isAI)
        {
            mod.Kill(player);
        }
        else
        {
            // Return to base / respawn
            if (gfPlayer && gfPlayer.isDeployed) 
            {
                if (teamID == attackingTeamID) 
                {
                    let hqPos: mod.Vector = mod.GetObjectPosition(attackersHQ);
                    mod.Teleport(player, hqPos, 0);
                }
                else 
                {
                    let hqPos: mod.Vector = mod.GetObjectPosition(defendersHQ);
                    mod.Teleport(player, hqPos, 0);
                }
            }
    
            if (teamID == attackingTeamID) {
                attackers.push(player)
            }
            mod.Heal(player, 150);
        }
        
        if(gfPlayer)
        {
            gfPlayer.loadoutUI?.destroy();
            await mod.Wait(.1);
            gfPlayer.loadoutUI?.open();
        }

        if (gfPlayer) 
        {
            gfPlayer.outOfRound = false;
        }

        mod.EnableInputRestriction(player, mod.RestrictedInputs.MoveForwardBack, true);
        mod.EnableInputRestriction(player, mod.RestrictedInputs.MoveLeftRight, true);
    }


    await mod.Wait(0.5);

    //MessageAllUI(MakeMessage("Intermission"), BLACKCOLOR);

    intermissionTimeRemaining = intermissionLength;
    while (intermissionTimeRemaining > 0) {
        await mod.Wait(1);
    }
    roundTimeRemaining = maxRoundTime;
    
    let attackingTeamSize: number = 0;
    let defendingTeamSize: number = 0;
    GFPlayer.playerInstances.forEach(player => {
        let gfPlayer = GFPlayer.get(player);
        let isAI = mod.GetSoldierState(player, mod.SoldierStateBool.IsAISoldier);
        
        if(gfPlayer && !isAI)
        {
            gfPlayer.loadoutUI?.close();
        }

        if (AIBackfill && mod.GetSoldierState(player, mod.SoldierStateBool.IsAISoldier)) 
        {
            mod.AIBattlefieldBehavior(player);
        }

        if (mod.GetObjId(mod.GetTeam(player)) == attackingTeamID) 
        {
            attackingTeamSize++;
        }
        else 
        {
            defendingTeamSize++;
        }
        
    });

    if (AIBackfill) 
    {
        console.log("There are ", attackingTeamSize, " members of attacking team");
        console.log("spawn ", (5 - attackingTeamSize), " AI to attacking team");
        console.log("There are ", defendingTeamSize, " members of defending team");
        console.log("spawn ", (5 - defendingTeamSize), " AI to defending team");
        
        // Spawn AI characters to backfill
        for (let i = 0; i < 2 - attackingTeamSize; i++) 
        {
            console.log("Spawn AI from spawner ID: ", mod.GetObjId(mod.GetSpawner(i + 10)), " to Team ID  ", attackingTeamID);
            mod.SpawnAIFromAISpawner(mod.GetSpawner(10), attackingTeam);
            await mod.Wait(0.1);
        }
        
        for (let i = 0; i < 2 - defendingTeamSize; i++) 
        {
            console.log("Spawn AI from spawner ID: ", mod.GetObjId(mod.GetSpawner(i + 15)), " to Team ID ", defendingTeamID);
            mod.SpawnAIFromAISpawner(mod.GetSpawner(11), defendingTeam);
            await mod.Wait(0.1);
        }
    }
    isInIntermission = false;
    roundStarted = true;
    for(const player of GFPlayer.playerInstances)
    {
        if (mod.GetSoldierState(player, mod.SoldierStateBool.IsAISoldier)) 
        {
            mod.EnableInputRestriction(player, mod.RestrictedInputs.MoveForwardBack, true);
            mod.EnableInputRestriction(player, mod.RestrictedInputs.MoveLeftRight, true);
            mod.AIBattlefieldBehavior(player);
        }
        Loadout.GiveCurrentLoadout(player);
        mod.SetPlayerMaxHealth(player, 150);
        await mod.Wait(.5); // for some reason I need this for enable input restriction to go through otherwise players get stuck
        mod.EnableInputRestriction(player, mod.RestrictedInputs.MoveForwardBack, false);
        mod.EnableInputRestriction(player, mod.RestrictedInputs.MoveLeftRight, false);
    }

    roundNum++;
}

async function EndRound(winners: mod.Team): Promise<void> 
{
    let winningTeamID: number = mod.GetObjId(winners);
    roundEnded = true;

    if (winningTeamID == mod.GetObjId(attackingTeam)) 
    {
        MessageAllUI(MakeMessage(mod.stringkeys.AttackersWin), REDCOLOR);
        team1Score++;
    }
    else 
    {
        MessageAllUI(MakeMessage(mod.stringkeys.DefendersWin), BLUECOLOR);
        team2Score++;
    }

    await mod.Wait(roundEndBuffer);

    roundStarted = false;

    if(CheckVictoryState())
    {
        return;
    }

     GFPlayer.playerInstances.forEach(player => {
        let gfPlayer = GFPlayer.get(player);
        if (gfPlayer) 
        {
            // Kill downed players (might be causing bugs if they're downed going into the next round)
            if (gfPlayer.isDeployed && mod.GetSoldierState(player, mod.SoldierStateBool.IsManDown)) 
            {
                mod.DealDamage(player, 100);
            }
        }
    });

    SetupRound();
}

export function OnPlayerEnterAreaTrigger(eventPlayer: mod.Player, eventAreaTrigger: mod.AreaTrigger)
{
    if(mod.GetObjId(eventAreaTrigger) == 30)
    {
        CaptureM.StartCaptureTimer();
        CaptureM.AddPlayerToList(eventPlayer);
    }
}

export function OnPlayerExitAreaTrigger(eventPlayer: mod.Player, eventAreaTrigger: mod.AreaTrigger) {
    if (mod.GetObjId(eventAreaTrigger) === 30) {
        CaptureM.RemovePlayerFromList(eventPlayer);
    }
}

function GetLivingPlayersOnTeam(team: mod.Team): mod.Player[] 
{
    let teamArr: mod.Player[] = [];
    let teamID = mod.GetObjId(team);
    GFPlayer.playerInstances.forEach(player => {
        let gfPlayer = GFPlayer.get(player);
        if (mod.GetObjId(mod.GetTeam(player)) == teamID && !gfPlayer?.outOfRound) 
        {
            teamArr.push(player);
        }
    });

    return teamArr;
}

async function CombatCountdown(): Promise<void> 
{
    combatCountdownStarted = true;
    console.log("Combat Countdown Started")

    // INSTANT_START debug flag will skip the countdown delay
    while (combatStartDelayRemaining > -1 && !INSTANT_START) 
    {
        UpdateAllLobbyUI();
        await mod.Wait(1);
        combatStartDelayRemaining--;
    }

    combatStarted = true;
    HideAllLobbyUI();
    return Promise.resolve();
    
}

function CheckVictoryState(): boolean {
    let scoreToWin = maxRounds / 2 + 1;

    if (team1Score >= scoreToWin) 
    {
        mod.EndGameMode(attackingTeam); 
        return true;
    }
    else if (team2Score >= scoreToWin) 
    {
        mod.EndGameMode(defendingTeam);
        return true;
    }
    return false;
}
//#endregion

//#region Helpers


function GetAttackingTeamHealth(): number
{
    let health: number = 0;
    GFPlayer.playerInstances.forEach(player => {
    let gfPlayer = GFPlayer.get(player);
        if (mod.GetObjId(mod.GetTeam(player)) == mod.GetObjId(attackingTeam) && !gfPlayer?.outOfRound) 
        {
            health += mod.GetSoldierState(player, mod.SoldierStateNumber.CurrentHealth);
        }
    });
    return mod.RoundToInteger(health);
}

function GetDefendingTeamHealth(): number
{
    let health: number = 0;
    GFPlayer.playerInstances.forEach(player => {
    let gfPlayer = GFPlayer.get(player);
        if (mod.GetObjId(mod.GetTeam(player)) == mod.GetObjId(defendingTeam) && !gfPlayer?.outOfRound) 
        {
            health += mod.GetSoldierState(player, mod.SoldierStateNumber.CurrentHealth);
        }
    });
    return mod.RoundToInteger(health);
}
function GetTeamWithMostHealth() : mod.Team
{
    let attackingTeamHealth: number = 0;
    let defendingTeamHealth: number = 0;
    GFPlayer.playerInstances.forEach(player => {
        let gfPlayer = GFPlayer.get(player);
        if (mod.GetObjId(mod.GetTeam(player)) == mod.GetObjId(attackingTeam) && !gfPlayer?.outOfRound) 
        {
            attackingTeamHealth += mod.GetSoldierState(player, mod.SoldierStateNumber.CurrentHealth);
        }
        else if(mod.GetObjId(mod.GetTeam(player)) == mod.GetObjId(defendingTeam) && !gfPlayer?.outOfRound)
        {
            defendingTeamHealth += mod.GetSoldierState(player, mod.SoldierStateNumber.CurrentHealth);
        }
    });

    if(attackingTeamHealth > defendingTeamHealth)
    {
        return attackingTeam;
    }
    else
    {
        return defendingTeam;
    }
}
function RemoveEquipment(player: mod.Player)
{
    mod.RemoveEquipment(player, mod.InventorySlots.PrimaryWeapon);
    mod.RemoveEquipment(player, mod.InventorySlots.SecondaryWeapon);
    mod.RemoveEquipment(player, mod.InventorySlots.GadgetOne);
    mod.RemoveEquipment(player, mod.InventorySlots.GadgetTwo);
}

function ResetPlayerLoadout(player: mod.Player, isOutOfRound: boolean) {
    if (mod.GetSoldierState(player, mod.SoldierStateBool.IsAlive)) {
        if (isOutOfRound)
        {
            mod.RemoveEquipment(player, mod.InventorySlots.SecondaryWeapon);
        }
    
        mod.AddEquipment(player, mod.Gadgets.Melee_Combat_Knife);
        mod.RemoveEquipment(player, mod.InventorySlots.PrimaryWeapon);
        try {
            mod.RemoveEquipment(player, mod.InventorySlots.GadgetOne);
        }
        catch(e) {
            
        }
        try {
            mod.RemoveEquipment(player, mod.InventorySlots.GadgetTwo);
        }
        catch(e) {
    
        }
    }
}

function GetRandomInt(max: number): number {
    return Math.floor(Math.random() * max);
}

function IsVectorValid(vec: mod.Vector): boolean {
    return !(mod.XComponentOf(vec) === 0 && mod.YComponentOf(vec) === 0 && mod.ZComponentOf(vec) === 0);
}

class H {
    static SpawnVFX(vfxId: any, targetpoint: mod.Vector, rotation: mod.Vector, scale: mod.Vector): mod.VFX;
    static SpawnVFX(vfxType: any, position: mod.Vector): mod.VFX;
    
    static SpawnVFX(
        vfxParam: any, 
        positionParam: mod.Vector, 
        rotationParam?: mod.Vector, 
        scaleParam?: mod.Vector
    ): mod.VFX | null {
        if (rotationParam !== undefined && scaleParam !== undefined) {
            // Handle the 4-parameter case
            const vfxObject = mod.SpawnObject(vfxParam, positionParam, rotationParam, scaleParam);
            mod.EnableVFX(vfxObject, true);
            const vfxInstance = mod.GetVFX(mod.GetObjId(vfxObject));
            return vfxInstance;
        } else {
            // Handle the 2-parameter case
            try {
                const vfxObject = mod.SpawnObject(vfxParam, positionParam, mod.CreateVector(0, 0, 0), mod.CreateVector(1, 1, 1));
                if (vfxObject) {
                    mod.EnableVFX(vfxObject, true);
                    const vfxInstance = mod.GetVFX(mod.GetObjId(vfxObject));
                    return vfxInstance;
                }
            } catch (error) {
            }
            MessageAllUI(MakeMessage("Error Spawning VFX"), REDCOLOR);
            return null;
        }
    }
}
//#endregion

//#region Loadout
class Loadout{
    primaryWeapon: mod.Weapons | undefined;
    secondaryWeapon:mod.Weapons | undefined;
    primaryAttachment: mod.WeaponAttachments | undefined;
    secondaryAttachment: mod.WeaponAttachments | undefined;
    weaponPackagePrimary: mod.WeaponPackage | undefined;
    weaponPackageSecondary: mod.WeaponPackage | undefined;
    gadgetOne : mod.Gadgets | undefined;
    gadgetTwo : mod.Gadgets | undefined;

    static currentLoadout: Loadout | undefined;

    constructor(
        primaryWeapon:mod.Weapons, 
        secondaryWeapon:mod.Weapons,
        primaryAttachment: mod.WeaponAttachments,
        secondaryAttachment: mod.WeaponAttachments,
        gadgetOne: mod.Gadgets,
        gadgetTwo: mod.Gadgets
    )
    {
        this.primaryWeapon = primaryWeapon;
        this.secondaryWeapon = secondaryWeapon;
        this.primaryAttachment = primaryAttachment;
        this.secondaryAttachment = secondaryAttachment;
        this.gadgetOne = gadgetOne;
        this.gadgetTwo = gadgetTwo;
    }

    static Init()
    {
        const primaryWeaponKeys = Object.keys(mod.Weapons).filter(k => isNaN(Number(k))); // object.keys returns array of names and numeric value 
        const primaryWeaponIndex = GetRandomInt(primaryWeaponKeys.length);
        const primaryWeaponKey = primaryWeaponKeys[primaryWeaponIndex] as keyof typeof mod.Weapons;
        
        const primaryAttachmentKeys = Object.keys(mod.WeaponAttachments).filter(k => isNaN(Number(k)));
        const primaryAttachmentIndex = GetRandomInt(primaryAttachmentKeys.length);
        const primaryAttachmentKey = primaryAttachmentKeys[primaryAttachmentIndex] as keyof typeof mod.WeaponAttachments;

        const secondaryWeaponKeys = Object.keys(mod.Weapons).filter(k => isNaN(Number(k)));
        const secondaryWeaponIndex = GetRandomInt(secondaryWeaponKeys.length);
        const secondaryWeaponKey = secondaryWeaponKeys[secondaryWeaponIndex] as keyof typeof mod.Weapons;
        
        const secondaryAttachmentKeys = Object.keys(mod.WeaponAttachments).filter(k => isNaN(Number(k)));
        const secondaryAttachmentIndex = GetRandomInt(secondaryAttachmentKeys.length);
        const secondaryAttachmentKey = secondaryAttachmentKeys[secondaryAttachmentIndex] as keyof typeof mod.WeaponAttachments;
        
        const gadgetKeys = Object.keys(mod.Gadgets).filter(k => isNaN(Number(k)));
        
        const gadgetOneIndex = GetRandomInt(gadgetKeys.length);
        const gadgetOneKey = gadgetKeys[gadgetOneIndex] as keyof typeof mod.Gadgets;

        const gadgetTwoIndex = GetRandomInt(gadgetKeys.length);
        const gadgetTwoKey = gadgetKeys[gadgetTwoIndex] as keyof typeof mod.Gadgets;
        
        const currentPrimaryWeapon = mod.Weapons[primaryWeaponKey];
        const currentSecondaryWeapon = mod.Weapons[secondaryWeaponKey];
        const currentPrimaryAttachment = mod.WeaponAttachments[primaryAttachmentKey];
        const currentSecondaryAttachment = mod.WeaponAttachments[secondaryAttachmentKey];
        const currentGadgetOne = mod.Gadgets[gadgetOneKey];
        const currentGadgetTwo = mod.Gadgets[gadgetTwoKey];

        this.currentLoadout = new Loadout(currentPrimaryWeapon, currentSecondaryWeapon, currentPrimaryAttachment, currentSecondaryAttachment, currentGadgetOne, currentGadgetTwo);
        this.currentLoadout.weaponPackagePrimary = mod.CreateNewWeaponPackage();
        this.currentLoadout.weaponPackageSecondary = mod.CreateNewWeaponPackage();
    }

    static async SwitchLoadout()
    {
        await mod.Wait(.1);
        this.CreatePrimaryWeaponPackage();
        this.CreateSecondaryWeaponPackage();
    }

    static async GiveCurrentLoadout(player: mod.Player)
    {
        // Sanity check
        if (!this.currentLoadout) {
            return;
        }

        // Make sure player has a clean inventory
        RemoveEquipment(player);
        await mod.Wait(0.1); 

        // ===== PRIMARY =====
        if (this.currentLoadout.weaponPackagePrimary && this.currentLoadout.primaryWeapon) {
            mod.AddEquipment(
                player,
                this.currentLoadout.primaryWeapon,
                this.currentLoadout.weaponPackagePrimary,
                mod.InventorySlots.PrimaryWeapon
            );
        }
        else if (this.currentLoadout.primaryWeapon) {
            mod.AddEquipment(player, this.currentLoadout.primaryWeapon, mod.InventorySlots.PrimaryWeapon);
        }

        // ===== SECONDARY =====
        if (this.currentLoadout.weaponPackageSecondary && this.currentLoadout.secondaryWeapon) {
            mod.AddEquipment(
                player,
                this.currentLoadout.secondaryWeapon,
                this.currentLoadout.weaponPackageSecondary,
                mod.InventorySlots.SecondaryWeapon
            );
        }
        else if (this.currentLoadout.secondaryWeapon) {
            mod.AddEquipment(player, this.currentLoadout.secondaryWeapon, mod.InventorySlots.SecondaryWeapon);
        }
        mod.ForceSwitchInventory(player, mod.InventorySlots.PrimaryWeapon);
        await mod.Wait(.1);

        // ===== GADGETS =====
        if (this.currentLoadout.gadgetOne) {
            mod.AddEquipment(player, this.currentLoadout.gadgetOne, mod.InventorySlots.GadgetOne);
        }

        if (this.currentLoadout.gadgetTwo) {
            mod.AddEquipment(player, this.currentLoadout.gadgetTwo, mod.InventorySlots.GadgetTwo);
        }
    }

    static GetCurrentWeaponPackages() : mod.WeaponPackage[]
    {
        let weaponPackages: mod.WeaponPackage[] = [];
        if(this.currentLoadout?.weaponPackagePrimary)
        {
            weaponPackages.push(this.currentLoadout.weaponPackagePrimary);
        }
        if(this.currentLoadout?.weaponPackageSecondary)
        {
            weaponPackages.push(this.currentLoadout.weaponPackageSecondary);
        }
        return weaponPackages;
    }

    static GetCurrentWeapons():mod.Weapons[]
    {
        let weapons: mod.Weapons[] = [];
        if(this.currentLoadout?.primaryWeapon)
        {
            weapons.push(this.currentLoadout.primaryWeapon);
        }
        if(this.currentLoadout?.secondaryWeapon)
        {
            weapons.push(this.currentLoadout.secondaryWeapon);
        }
        return weapons;
    }

    static CreatePrimaryWeaponPackage() : boolean
    {
        if(!this.currentLoadout)
        {
            return false;
        }

        try
        {
            if(this.currentLoadout.weaponPackagePrimary && this.currentLoadout.primaryAttachment)
            {
                mod.AddAttachmentToWeaponPackage(this.currentLoadout.primaryAttachment, this.currentLoadout.weaponPackagePrimary);
                return true;
            }
        }
        catch
        {
            this.currentLoadout.weaponPackagePrimary = undefined;
            return false;
        }
        this.currentLoadout.weaponPackagePrimary = undefined;
        return false;
    }

    static CreateSecondaryWeaponPackage() : boolean
    {
        if(!this.currentLoadout)
        {
            return false;
        }

        try
        {
            if(this.currentLoadout.weaponPackageSecondary && this.currentLoadout.secondaryAttachment)
            {
                mod.AddAttachmentToWeaponPackage(this.currentLoadout.secondaryAttachment, this.currentLoadout.weaponPackageSecondary);
                return true;
            }
        }
        catch
        {
            this.currentLoadout.weaponPackageSecondary = undefined;
            return false;
        }
        this.currentLoadout.weaponPackageSecondary = undefined;
        return false;
    }

    static AddWeaponPackagePrimary(player: mod.Player, wPackagePrimary : mod.WeaponPackage)
    {
        if(this.currentLoadout && this.currentLoadout.primaryWeapon)
        {
            mod.AddEquipment(player, this.currentLoadout.primaryWeapon, wPackagePrimary, mod.InventorySlots.PrimaryWeapon);
        }
    }

    static AddWeaponPackageSecondary(player: mod.Player, wPackage: mod.WeaponPackage)
    {
        if(this.currentLoadout && this.currentLoadout.secondaryWeapon)
        {
            mod.AddEquipment(player, this.currentLoadout.secondaryWeapon, wPackage, mod.InventorySlots.SecondaryWeapon);
        }
    }

    static AddPrimaryWeaponBasic(player: mod.Player)
    {
        if(!this.currentLoadout || !this.currentLoadout.primaryWeapon)
        {
            return;
        }
        mod.AddEquipment(player, this.currentLoadout.primaryWeapon, mod.InventorySlots.PrimaryWeapon);
    }

    static AddSecondaryWeaponBasic(player: mod.Player)
    {
        if(!this.currentLoadout || !this.currentLoadout.secondaryWeapon)
        {
            return;
        }
        mod.AddEquipment(player, this.currentLoadout.secondaryWeapon, mod.InventorySlots.SecondaryWeapon);
    }

    static AddGadgets(player: mod.Player)
    {
        if(this.currentLoadout && this.currentLoadout.gadgetOne && this.currentLoadout.gadgetTwo)
        {
            mod.AddEquipment(player, this.currentLoadout.gadgetOne, mod.InventorySlots.GadgetOne);
            mod.AddEquipment(player, this.currentLoadout.gadgetTwo, mod.InventorySlots.GadgetTwo);
        }
    }

    static ResetLoadout()
    {
        if(this.currentLoadout)
        {
            this.currentLoadout.primaryAttachment = undefined;
            this.currentLoadout.secondaryAttachment = undefined;
            this.currentLoadout.primaryWeapon = undefined;
            this.currentLoadout.secondaryWeapon = undefined;
            this.currentLoadout.weaponPackagePrimary = undefined;
            this.currentLoadout.weaponPackageSecondary = undefined;
            this.currentLoadout.gadgetOne = undefined;
            this.currentLoadout.gadgetTwo = undefined;
        }
    }
}
//#endregion

//#region Capture Point

class CapturePoint{
    worldIcon: mod.WorldIcon;
    areaTrigger:mod.AreaTrigger;
    position: mod.Vector;
    vfx: mod.VFX[] | undefined;

    static currentCapturePoint: CapturePoint | undefined;
    constructor(
        worldIcon: mod.WorldIcon,
        areaTriggerId: mod.AreaTrigger,
        position: mod.Vector
    ) {
        this.worldIcon = worldIcon;
        this.areaTrigger = areaTriggerId;
        this.position = position;
        this.vfx = [];
    }

    static Init()
    {
       this.currentCapturePoint = new CapturePoint(
            mod.GetWorldIcon(40),
            mod.GetAreaTrigger(30),
            mod.GetObjectPosition(mod.GetHQ(100))
        )
    }

    static ActivateCapturePoint()
    {
        this.currentCapturePoint?.Activate(true);
        this.currentCapturePoint?.ExtractionPointVFXHandler();
    }

    async ExtractionPointVFXHandler() 
    {
        await mod.Wait(.1);
        this.vfx?.push(H.SpawnVFX(mod.RuntimeSpawn_Common.FX_Granite_Strike_Smoke_Marker_Yellow, this.position));
    }


    Activate(active: boolean) 
    {
        if (active) 
        {
            mod.EnableAreaTrigger(this.areaTrigger, true);
            mod.EnableWorldIconImage(this.worldIcon, true);
            mod.EnableWorldIconText(this.worldIcon, true);
            mod.SetWorldIconText(this.worldIcon, MakeMessage(mod.stringkeys.CapturePointText));
        } 
        else 
        {
            mod.EnableAreaTrigger(this.areaTrigger, false);
            mod.EnableWorldIconImage(this.worldIcon, false);
            mod.EnableWorldIconText(this.worldIcon, false);
        }
    }

    static Deactivate()
    {
        this.currentCapturePoint?.vfx?.forEach(element => {
            mod.EnableVFX(element, false);
        });
        
        if(this.currentCapturePoint?.vfx)
        {
            this.currentCapturePoint.vfx = [];
        }

        this.currentCapturePoint?.Activate(false);
    }
}

//#endregion

//#region Capture Manager
class CaptureManager {
    CaptureProgress = captureTime;
    CurrentState: CaptureState = CaptureState.Idle;
    IsBeingCaptured = false;
    CurrentTeam: number | null = null;
    CapturingTeam: number | null = null;
    CollidingPlayers: mod.Player[] = [];

    async StartCaptureTimer() {
        while (!HasBeenCaptured && roundEnded == false) {
            const teamsPresent = this.GetUniqueTeams(this.CollidingPlayers);

            if (teamsPresent.length === 0) {
                CurrentCaptureState = CaptureState.Idle;

            } else if (teamsPresent.length === 1) {
                this.CurrentTeam = mod.GetObjId(mod.GetTeam(this.CollidingPlayers[0]));
                console.log("CurrentTeam set: " + this.CurrentTeam);

                if (this.CapturingTeam === null) {
                    this.CapturingTeam = this.CurrentTeam;
                    CurrentCaptureState = CaptureState.Capturing;
                } else if (this.CapturingTeam === this.CurrentTeam) {
                    CurrentCaptureState = CaptureState.Capturing;
                } else {
                    this.CapturingTeam = this.CurrentTeam;
                    CaptureProgress = captureTime;
                    CurrentCaptureState = CaptureState.Capturing;
                }

            } else {
                CurrentCaptureState = CaptureState.Contested;
            }

            switch (CurrentCaptureState) {
                case CaptureState.Idle:
                    CaptureProgress = captureTime;
                    this.CapturingTeam = null;
                    this.IsBeingCaptured = false;
                    //this.ToggleAlarmSFX();
                    //console.log("IDLE, time left: " + CaptureProgress);
                    break;

                case CaptureState.Capturing:
                    CaptureProgress--;
                    this.IsBeingCaptured = true;
                    //this.ToggleAlarmSFX();
                    this.CurrentTeam = mod.GetObjId(mod.GetTeam(this.CollidingPlayers[0]));
                    //console.log("CAPTURING, time left: " + CaptureProgress);
                    MessageAllUI(MakeMessage(mod.stringkeys.CaptureTimerCountdown, this.CurrentTeam, CaptureProgress), REDCOLOR);
                    break;

                case CaptureState.Contested:
                    //console.log("CONTESTED, time left: " + CaptureProgress);
                    MessageAllUI(MakeMessage(mod.stringkeys.CaptureTimerInterrupted), REDCOLOR);
                    break;
            }

            if (CaptureProgress <= 0) {
                HasBeenCaptured = true;
                this.IsBeingCaptured = false;
                CurrentCaptureState = CaptureState.Idle;
                EndRound(mod.GetTeam(this.CollidingPlayers[0]));
                //this.TriggerVictory(this.CollidingPlayers[0]);
            }
            //console.log("Tick 1s");
            await mod.Wait(1);
        }
    }

    // async StartLateJoinTimer() {
    //     while (!HasBeenCaptured) 
    //         console.log("Tick 0.5s");
    //         await mod.Wait(0.5);
    // }

    ToggleAlarmSFX() {
        var StartSFX = mod.SpawnObject(AlarmSFX, mod.CreateVector(0, 0, 0), mod.CreateVector(0, 0, 0), mod.CreateVector(0, 0, 0));
        if (this.IsBeingCaptured) {
            mod.EnableSFX(StartSFX, true);
            mod.PlaySound(StartSFX, 80, mod.GetTeam(1));
            mod.PlaySound(StartSFX, 80, mod.GetTeam(2));
            mod.PlaySound(StartSFX, 80, mod.GetTeam(3));
            mod.PlaySound(StartSFX, 80, mod.GetTeam(4));
        } else {
            mod.EnableSFX(StartSFX, false);
        }

    }

    AddPlayerToList(eventPlayer: mod.Player) {
        this.CollidingPlayers.push(eventPlayer);
    }

    RemovePlayerFromList(eventPlayer: mod.Player) {
        this.CollidingPlayers = this.CollidingPlayers.filter(player => mod.GetObjId(player) !== mod.GetObjId(eventPlayer));
    }

    GetUniqueTeams(players: mod.Player[]): number[] {
        const teamSet = new Set<number>();

        for (const player of players) {
            const teamId = mod.GetObjId(mod.GetTeam(player));
            //console.log("Team Id is: " + teamId);
            teamSet.add(teamId);
        }

        return Array.from(teamSet);
    }

    ResetCapturePoint()
    {
        this.CurrentState = CaptureState.Idle;
        this.CaptureProgress = captureTime;
        this.IsBeingCaptured = false;
        this.CurrentTeam = null;
        this.CapturingTeam = null;
        this.CollidingPlayers = [];
        HasBeenCaptured = false;
    }

    // async CleanUpCustomUI() {
    //     await mod.Wait(2);
    //     HideAllMessageUI();
    //     HideAllLobbyUI();
    // }

}
//#endregion

//#region Player
class GFPlayer 
{
    player: mod.Player;
    playerId: number;
    maxHealth = 100;
    currentHealth = 100;
    bonusDamage = 0;

    // stats:
    kills: number = 0;
    deaths: number = 0;
    totalCashEarned: number = 0;

    isDeployed = false;
    hasDeployed = false;

    outOfRound: boolean = false;

    lobbyUI;
    messageUI;
    scoreUI;
    loadoutUI;

    static playerInstances: mod.Player[] = [];

    constructor(player: mod.Player) {
        this.player = player;
        this.playerId = mod.GetObjId(player);
        GFPlayer.playerInstances.push(this.player);
        if(!mod.GetSoldierState(player, mod.SoldierStateBool.IsAISoldier))
        {
            this.lobbyUI = new LobbyUI(this);
            this.messageUI = new MessageUI(this);
            this.scoreUI = new ScoreUI(this);
            this.loadoutUI = new LoadoutUI(this);
        }
    }

    static #allGfPlayers: { [key: number] : GFPlayer }  = {};

    static get(player: mod.Player) {
        if (!gameOver && mod.GetObjId(player) > -1) {
            let index = mod.GetObjId(player);

            let gfPlayer = this.#allGfPlayers[index];
            if (!gfPlayer) {
                gfPlayer = new GFPlayer(player);
                this.#allGfPlayers[index] = gfPlayer;
            }

            return gfPlayer;
        }
        return undefined;
    }

        static removeInvalidJSPlayers(invalidPlayerId: number){
        if (!gameOver){
            let allPlayersLength = Object.keys((GFPlayer.#allGfPlayers)).length;
            let n = 0;
            let indexToRemove = -1;
            GFPlayer.playerInstances.forEach((indexPlayer) => {
                if (mod.GetObjId(GFPlayer.playerInstances[n]) < 0){
                    indexToRemove = n;
                } 
                n++
            })

            this.#allGfPlayers[invalidPlayerId].destroyUI(); // Brute force disallow the double UI bug
            delete this.#allGfPlayers[invalidPlayerId];

            if (indexToRemove > -1){
                GFPlayer.playerInstances.splice(indexToRemove, 1)
            }
            allPlayersLength = Object.keys((GFPlayer.#allGfPlayers)).length;
        }  
    }

    destroyUI() {
    this.lobbyUI?.close();
    this.messageUI?.close();
    this.scoreUI?.close();
    }

  }



  export async function OnPlayerJoinGame(eventplayer: mod.Player) 
  {
    mod.DisplayCustomNotificationMessage(mod.Message("Good luck have fun"), mod.CustomNotificationSlots.HeaderText, 10);
    let gfPlayer = GFPlayer.get(eventplayer);
    if (!gfPlayer)
        return;

    // Check if this is a human player or not. 
    if (mod.GetSoldierState(eventplayer, mod.SoldierStateBool.IsAISoldier) == false) {

        // Show the pre-game lobby window, assuming combat hasn't started. 
        if (!combatStarted) {
            gfPlayer.lobbyUI?.open();
            initialPlayerCount++;
            UpdateAllLobbyUI();
        }

    }
    else {
        // The player is not a human so we will ignore them.
    }

    if (roundStarted) {
        //mod.EnablePlayerDeploy(player, false);
    }

    Loadout.GiveCurrentLoadout(eventplayer);
  }

  export function OnPlayerDeployed(eventPlayer: mod.Player): void {
    let gfPlayer = GFPlayer.get(eventPlayer);
    let teamID = mod.GetObjId(mod.GetTeam(eventPlayer));
    let attackingTeamID = mod.GetObjId(attackingTeam);
    if (gfPlayer) {
        gfPlayer.isDeployed = true;
        
        if (roundStarted && !roundEnded) {
            // covers late joiners
            gfPlayer.outOfRound = true;
        }
        else {
            gfPlayer.outOfRound = false;
        }

        if (!gfPlayer.outOfRound) {
            if (teamID == attackingTeamID) {
                let hqPos: mod.Vector = mod.GetObjectPosition(attackersHQ);
                mod.Teleport(eventPlayer, hqPos, 0);
            }
            else {
                let hqPos: mod.Vector = mod.GetObjectPosition(defendersHQ);
                mod.Teleport(eventPlayer, hqPos, 0);
            }
        }
        
        if(isInIntermission == false)
        {
            if (gfPlayer.outOfRound) 
            {
                if (teamID == attackingTeamID) {
                    mod.Teleport(eventPlayer, mod.GetObjectPosition(mod.GetHQ(300)), 0);
                }
                else {
                    mod.Teleport(eventPlayer, mod.GetObjectPosition(mod.GetHQ(200)), 0);
                }
    
                ResetPlayerLoadout(eventPlayer, true);
                return;
            }
        }
        else 
        {
            mod.EnableInputRestriction(eventPlayer, mod.RestrictedInputs.MoveForwardBack, true);
            mod.EnableInputRestriction(eventPlayer, mod.RestrictedInputs.MoveLeftRight, true);
            Loadout.GiveCurrentLoadout(eventPlayer);
        }
    }
  
  }
export function OnPlayerDied(
    eventPlayer: mod.Player,
    eventOtherPlayer: mod.Player,
    eventDeathType: mod.DeathType,
    eventWeaponUnlock: mod.WeaponUnlock
  ): void
  { 
    if(roundEnded)
    {
        return;
    }

    let gfPlayer = GFPlayer.get(eventPlayer);
    if (gfPlayer) {
        if (roundStarted && !roundEnded && !isInIntermission) {
            gfPlayer.outOfRound = true;
        }
    }

    if (combatStarted && !roundEnded && !isInIntermission) {
        let deadPlayerTeamID: number = mod.GetObjId(mod.GetTeam(eventPlayer));
        let survivingTeamMembers: mod.Player[] = GetLivingPlayersOnTeam(mod.GetTeam(eventPlayer));

        if (survivingTeamMembers.length == 0) {
            if (mod.GetSoldierState(eventPlayer, mod.SoldierStateBool.IsManDown)) {
                mod.DealDamage(eventPlayer, 100);
            }
            // Defending team all dying is always a win for the attackers
            if (deadPlayerTeamID == mod.GetObjId(defendingTeam)) {
                EndRound(attackingTeam);
            }
            else if(deadPlayerTeamID == mod.GetObjId(attackingTeam)){
                EndRound(defendingTeam);
            }
        }
        
    }
}

export function OnPlayerUndeploy(eventPlayer: mod.Player): void {
    let gfPlayer = GFPlayer.get(eventPlayer);
    if (gfPlayer)
    {
        gfPlayer.isDeployed = false;
    }
}

export async function OnPlayerLeaveGame(playerId: number) {

    // reduce player count. 
    GFPlayer.removeInvalidJSPlayers(playerId);

    // Updated valid combatants count

    if (combatCountdownStarted && !gameOver) {
        //validCombatants = GetNumberOfPlayersOnTeam(combatTeam);
        //UpdateValidCombatantsUI();
        //CheckVictoryState();
    } else if (!combatCountdownStarted) {
        if (!gameOver) {
            initialPlayerCount--;
            UpdateAllLobbyUI();
        }
    }
}

//#endregion

//#region UI

type UIVector = mod.Vector | number[];

interface UIParams {
    name: string;
    type: string;
    position: any;
    size: any;
    anchor: mod.UIAnchor;
    parent: mod.UIWidget;
    visible: boolean;
    textLabel: string;
    textColor: UIVector;
    textAlpha: number;
    textSize: number;
    textAnchor: mod.UIAnchor;
    padding: number;
    bgColor: UIVector;
    bgAlpha: number;
    bgFill: mod.UIBgFill;
    imageType: mod.UIImageType;
    imageColor: UIVector;
    imageAlpha: number;
    teamId?: mod.Team;
    playerId?: mod.Player;
    children?: any[];
    buttonEnabled: boolean;
    buttonColorBase: UIVector;
    buttonAlphaBase: number;
    buttonColorDisabled: UIVector;
    buttonAlphaDisabled: number;
    buttonColorPressed: UIVector;
    buttonAlphaPressed: number;
    buttonColorHover: UIVector;
    buttonAlphaHover: number;
    buttonColorFocused: UIVector;
    buttonAlphaFocused: number;
}

class LoadoutUI 
{
    #gfPlayer;
    #rootwidget: mod.UIWidget | undefined;
    #isLoadoutUIVisible = false;

    constructor(gfPlayer: GFPlayer)
    {
        this.#gfPlayer = gfPlayer;
    }

    open()
    {
        if(!this.#rootwidget)
        {
            this.#create();
        }
        if(!this.#rootwidget) return;
        mod.SetUIWidgetVisible(this.#rootwidget, true);
        this.#isLoadoutUIVisible = true;
    }

    close()
    {
        if(this.#rootwidget)
        {
            mod.SetUIWidgetVisible(this.#rootwidget, false);
            this.#isLoadoutUIVisible = false;
        }
    }

    isOpen()
    {
        return this.#isLoadoutUIVisible;
    }

    #create()
    {
        this.#rootwidget = ParseUI({
            type: "Container",
            size: [1200, 600],
            position: [0, 0],
            anchor: mod.UIAnchor.Center,
            bgFill: mod.UIBgFill.Blur,
            bgColor: mod.CreateVector(0, 0, 0),
            bgAlpha: .75
        })
        if(!this.#rootwidget)
        {
            return;
        }
        if(Loadout.currentLoadout?.weaponPackagePrimary && Loadout.currentLoadout.primaryWeapon)
        {
            mod.AddUIWeaponImage(
                mod.stringkeys.loadoutprimaryslotUI,
                mod.CreateVector(0, 0, 0),
                mod.CreateVector(300, 300, 0),
                mod.UIAnchor.TopLeft,
                Loadout.currentLoadout.primaryWeapon,
                this.#rootwidget,
                Loadout.currentLoadout.weaponPackagePrimary
            )  
        }
        else if(Loadout.currentLoadout?.primaryWeapon)
        {
            mod.AddUIWeaponImage(
                mod.stringkeys.loadoutprimaryslotUI,
                mod.CreateVector(0, 0, 0,),
                mod.CreateVector(300, 300, 0),
                mod.UIAnchor.TopLeft,
                Loadout.currentLoadout.primaryWeapon,
                this.#rootwidget
            )
        }

        if(Loadout.currentLoadout?.weaponPackageSecondary && Loadout.currentLoadout.secondaryWeapon)
        {
                mod.AddUIWeaponImage(
                mod.stringkeys.loadoutsecondaryslotUI,
                mod.CreateVector(300, 0, 0),
                mod.CreateVector(300, 300, 0),
                mod.UIAnchor.TopLeft,
                Loadout.currentLoadout.secondaryWeapon,
                this.#rootwidget,
                Loadout.currentLoadout.weaponPackageSecondary
            )  
        }
        else if(Loadout.currentLoadout?.secondaryWeapon)
        {
                mod.AddUIWeaponImage(
                mod.stringkeys.loadoutsecondaryslotUI,
                mod.CreateVector(300, 0, 0),
                mod.CreateVector(300, 300, 0),
                mod.UIAnchor.TopLeft,
                Loadout.currentLoadout.secondaryWeapon,
                this.#rootwidget
            )  
        }

        if(Loadout.currentLoadout?.gadgetOne)
        {
            mod.AddUIGadgetImage(
                mod.stringkeys.loadoutgadgetoneslotUI,
                mod.CreateVector(0, 300, 0),
                mod.CreateVector(150, 150, 0),
                mod.UIAnchor.TopLeft,
                Loadout.currentLoadout.gadgetOne,
                this.#rootwidget
            )
        }

        if(Loadout.currentLoadout?.gadgetTwo)
        {
            mod.AddUIGadgetImage(
                mod.stringkeys.loadoutgadgettwoslotUI,
                mod.CreateVector(300, 300, 0),
                mod.CreateVector(150, 150, 0),
                mod.UIAnchor.TopLeft,
                Loadout.currentLoadout.gadgetTwo,
                this.#rootwidget
            )
        }
    }

    destroy()
    {
        if(!this.#rootwidget)
        {
            return;
        }
        mod.DeleteUIWidget(this.#rootwidget);
        this.#rootwidget = undefined;
    }
}

class ScoreUI {
    #gfPlayer;
    #rootWidget: mod.UIWidget|undefined;
    
    #containerWidth = 200;
    #containerHeight = 160;
    #teamColor: mod.Vector = mod.CreateVector(0, 0, 0);
    #isIndicatorVisible = false;

    #roundTime: mod.UIWidget|undefined;
    #allyTeamScore: mod.UIWidget|undefined;
    #enemyTeamScore: mod.UIWidget|undefined;
    #teamDesignation: mod.UIWidget|undefined;
    #attackingTeamHealth: mod.UIWidget|undefined;
    #defendingTeamHealth: mod.UIWidget|undefined;

    constructor(gfPlayer: GFPlayer) {
        this.#gfPlayer = gfPlayer;
        console.log("Create score UI for ", gfPlayer.player, " with ID: ", gfPlayer.playerId)
        this.#create();
        if (!this.#rootWidget)
            return;

        mod.SetUIWidgetVisible(this.#rootWidget, true);
    }
    

    refresh() {
        if (!this.#roundTime || !this.#allyTeamScore || !this.#enemyTeamScore || !this.#teamDesignation || !this.#attackingTeamHealth || !this.#defendingTeamHealth)
        {
            return;
        }

        // refresh the lobby status text:
        let time: number; // Either display setup/buy time or round time remaining
        if (roundStarted) {
            time = roundTimeRemaining;
            if (mod.GetObjId(attackingTeam) == mod.GetObjId(mod.GetTeam(this.#gfPlayer.player))) {
                this.#teamColor = mod.CreateVector(1, 0.3, 0.3);
                mod.SetUITextLabel(this.#teamDesignation, MakeMessage(mod.stringkeys.attackingTeam));
                mod.SetUIWidgetBgColor(this.#teamDesignation, this.#teamColor)
            }
            else {
                this.#teamColor = mod.CreateVector(0, 0.7, 1);
                mod.SetUITextLabel(this.#teamDesignation, MakeMessage(mod.stringkeys.defendingTeam));
                mod.SetUIWidgetBgColor(this.#teamDesignation, this.#teamColor);
            }
        }
        else {
            time = intermissionTimeRemaining;
            mod.SetUITextLabel(this.#teamDesignation, MakeMessage(mod.stringkeys.intermissionPhase));
            //console.log("there is ", time, " time remaining in the buy phase");
        }


        let minutes = Math.max(Math.floor(time / 60), 0);
        let seconds = Math.max(Math.ceil(time % 60), 0);
        let seconds1 = Math.max(Math.floor(seconds / 10), 0);
        let seconds2 = Math.max(Math.floor(seconds % 10), 0);

        mod.SetUITextLabel(this.#roundTime, MakeMessage(mod.stringkeys.roundTime, minutes, seconds1, seconds2));
        mod.SetUITextLabel(this.#attackingTeamHealth, MakeMessage(mod.stringkeys.attackingteamhealth, GetAttackingTeamHealth()));
        mod.SetUITextLabel(this.#defendingTeamHealth, MakeMessage(mod.stringkeys.defendingteamhealth, GetDefendingTeamHealth()));
        // #allyTeamScore is just the score on the left, and #enemyTeamScore is the one on the right
        // so really #allyTeamScore is "allied team" score and #enemyTeamScore is "enemy team score"
        if (mod.GetObjId(mod.GetTeam(this.#gfPlayer.player)) == 1) {
            mod.SetUITextLabel(this.#allyTeamScore, MakeMessage(mod.stringkeys.score, team1Score));
            mod.SetUITextLabel(this.#enemyTeamScore, MakeMessage(mod.stringkeys.score, team2Score));
        }
        else {
            mod.SetUITextLabel(this.#allyTeamScore, MakeMessage(mod.stringkeys.score, team2Score));
            mod.SetUITextLabel(this.#enemyTeamScore, MakeMessage(mod.stringkeys.score, team1Score));
        }

        mod.SetUITextColor(this.#allyTeamScore, mod.CreateVector(1, 0.3, 0.3));
        mod.SetUITextColor(this.#enemyTeamScore, mod.CreateVector(0, 0.7, 1));
    }

    #create() {
        this.#isIndicatorVisible = true;
        // background:
        this.#rootWidget = ParseUI({
            type: "Container",
            size: [this.#containerWidth, this.#containerHeight],
            position: [0, 30],
            anchor: mod.UIAnchor.TopCenter,
            bgFill: mod.UIBgFill.Blur,
            //bgColor: this.#activeTabBgColor,
            bgAlpha: 1,
            playerId: this.#gfPlayer.player,
        });
        this.#roundTime = ParseUI({
            type: "Text",
            parent: this.#rootWidget,
            textSize: 24,
            position: [0, 10, 0],
            size: [this.#containerWidth / 3, 50],
            anchor: mod.UIAnchor.TopCenter,
            textAnchor: mod.UIAnchor.Center,
            bgAlpha: 0,
            bgColor: [0, 0, 0],
            textLabel: MakeMessage(mod.stringkeys.roundTime, "05", "00"),
        });
        this.#allyTeamScore = ParseUI({
            type: "Text",
            parent: this.#rootWidget,
            textSize: 24,
            position: [4, 20, 0],
            size: [this.#containerWidth / 4, 50],
            anchor: mod.UIAnchor.TopLeft,
            textAnchor: mod.UIAnchor.TopLeft,
            bgAlpha: 0,
            bgColor: [0, 0, 0],
            textLabel: MakeMessage(mod.stringkeys.score, 0),
        });
        this.#enemyTeamScore = ParseUI({
            type: "Text",
            parent: this.#rootWidget,
            textSize: 24,
            position: [4, 20, 0],
            size: [this.#containerWidth / 4, 50],
            anchor: mod.UIAnchor.TopRight,
            textAnchor: mod.UIAnchor.TopRight,
            bgAlpha: 0,
            bgColor: [0, 0, 0],
            textLabel: MakeMessage(mod.stringkeys.score, 0),
        });
        this.#teamDesignation = ParseUI({
            type: "Text",
            parent: this.#rootWidget,
            textSize: 24,
            position: [0, -50, 0],
            size: [this.#containerWidth * 2 / 3, 50],
            anchor: mod.UIAnchor.BottomCenter,
            textAnchor: mod.UIAnchor.Center,
            bgAlpha: 0.5,
            bgColor: this.#teamColor,
            textColor: [1, 1, 1],
            textLabel: MakeMessage(mod.stringkeys.waiting, 0),
        });
        this.#attackingTeamHealth = ParseUI({
            type: "Text",
            parent: this.#rootWidget,
            textSize: 22,
            position: [0, 40, 0],  // push downward
            size: [this.#containerWidth / 3, 40],
            anchor: mod.UIAnchor.BottomLeft,
            textAnchor: mod.UIAnchor.CenterLeft,
            textColor: [1, 0.3, 0.3], //0, 0.7, 1
            textLabel: MakeMessage(mod.stringkeys.attackingteamhealth, 300),
        });

        this.#defendingTeamHealth = ParseUI({
            type: "Text",
            parent: this.#rootWidget,
            textSize: 22,
            position: [0, 40, 0],
            size: [this.#containerWidth / 3, 40],
            anchor: mod.UIAnchor.BottomRight,
            textAnchor: mod.UIAnchor.CenterRight,
            textColor: [0, 0.7, 1],
            textLabel: MakeMessage(mod.stringkeys.defendingteamhealth, 300),
        });
    }

    close() {
        if (this.#rootWidget) {
            mod.SetUIWidgetVisible(this.#rootWidget, false);
            this.#isIndicatorVisible = false;
        }
    }

    isOpen() {
        return this.#isIndicatorVisible;
    }
}

class MessageUI {
    gfPlayer;
    #rootWidget: mod.UIWidget|undefined;

    #containerWidth = 700;
    #containerHeight = 100;
    #lineBreakHeight = 3;
    #backgroundSpacing = 4;
    #activeTabBgColor = [0, 0, 0];

    #messageText: mod.UIWidget|undefined;

    #isUIVisible = false;

    constructor(gfPlayer: GFPlayer) {
        this.gfPlayer = gfPlayer;
    }

    open(message: mod.Message, textColor: number[]) {
        if (!this.#rootWidget)
            this.#create(message, textColor);
        else {
            this.refresh(message);
            if (this.#messageText && textColor.length >= 3)
                mod.SetUITextColor(this.#messageText, mod.CreateVector(textColor[0], textColor[1], textColor[2]));
        }
        
        if (!this.#rootWidget)
            return;

        mod.SetUIWidgetVisible(this.#rootWidget, true);
        this.#isUIVisible = true;
    }

    close() {
        if (this.#rootWidget) {
            mod.SetUIWidgetVisible(this.#rootWidget, false);
            this.#isUIVisible = false;
        }
    }

    isOpen() {
        return this.#isUIVisible;
    }

    refresh(message: mod.Message) {
        if (!this.#messageText) {
            return;
        }
        mod.SetUITextLabel(this.#messageText, message);

    }

    #create(message: mod.Message, textColor: number[]) {
        // background:
        this.#rootWidget = ParseUI({
            type: "Container",
            size: [this.#containerWidth, this.#containerHeight],
            position: [0, 100],
            anchor: mod.UIAnchor.BottomCenter,
            bgFill: mod.UIBgFill.Blur,
            bgColor: this.#activeTabBgColor,
            bgAlpha: 1,
            playerId: this.gfPlayer.player,
            children: [{
                // Black Background
                type: "Container",
                position: [0, 0],
                size: [this.#containerWidth - this.#backgroundSpacing, this.#containerHeight - this.#backgroundSpacing],
                anchor: mod.UIAnchor.Center,
                bgFill: mod.UIBgFill.Blur,
                bgColor: BLACKCOLOR,
                bgAlpha: 1,
            },
        ]});
        // message
        this.#messageText = ParseUI({
            type: "Text",
            parent: this.#rootWidget,
            textSize: 36,
            position: [0, 30, 0],
            size: [this.#containerWidth, 50],
            anchor: mod.UIAnchor.BottomCenter,
            textAnchor: mod.UIAnchor.Center,
            bgAlpha: 0,
            textColor: textColor,
            textLabel: message,
        });
    }
}

class LobbyUI {
    #gfPlayer;
    #rootWidget: mod.UIWidget|undefined;

    #containerWidth = 700;
    #containerHeight = 300;
    #lineBreakHeight = 3;
    #backgroundSpacing = 4;
    #activeTabBgColor = BLACKCOLOR;

    #lobbyStatusText: mod.UIWidget|undefined;

    #isUIVisible = false;

    constructor(gfPlayer: GFPlayer) {
        this.#gfPlayer = gfPlayer;
    }

    open() {
        if (!this.#rootWidget)
            this.#create();
        if (!this.#rootWidget)
            return;
        // this.refresh();
        mod.SetUIWidgetVisible(this.#rootWidget, true);
        this.#isUIVisible = true;
    }

    close() {
        if (this.#rootWidget) {
            mod.SetUIWidgetVisible(this.#rootWidget, false);
            this.#isUIVisible = false;
        }
    }

    isOpen() {
        return this.#isUIVisible;
    }

    refresh() {
        if (!this.#lobbyStatusText)
        {
            return;
        }
        //refresh the lobby status text:
        if (combatCountdownStarted) {
            mod.SetUITextLabel(this.#lobbyStatusText, MakeMessage(mod.stringkeys.combatStartDelayCountdown, combatStartDelayRemaining));
        }
        else {
            mod.SetUITextLabel(this.#lobbyStatusText, MakeMessage(mod.stringkeys.waitingforplayersX, initialPlayerCount, 2, minimumInitialPlayerCount));
        }
    }

    #create() {
        // background:
        this.#rootWidget = ParseUI({
            type: "Container",
            size: [this.#containerWidth, this.#containerHeight],
            position: [0, 100],
            anchor: mod.UIAnchor.TopCenter,
            bgFill: mod.UIBgFill.Solid,
            bgColor: this.#activeTabBgColor,
            bgAlpha: 1,
            playerId: this.#gfPlayer.player,
            children: [{
                // Black Background
                type: "Container",
                position: [0, 0],
                size: [this.#containerWidth - this.#backgroundSpacing, this.#containerHeight - this.#backgroundSpacing],
                anchor: mod.UIAnchor.Center,
                bgFill: mod.UIBgFill.Solid,
                bgColor: [0.1, 0.1, 0.1],
                bgAlpha: 1
            }, {
                // Line Break Line
                type: "Container",
                position: [0, 100],
                size: [this.#containerWidth - 50, this.#lineBreakHeight],
                anchor: mod.UIAnchor.BottomCenter,
                bgFill: mod.UIBgFill.Solid,
                bgColor: BLACKCOLOR,
                bgAlpha: 1
            }, {
                // Experience Title Text:
                type: "Text",
                textSize: 72,
                position: [0, 25, 0],
                size: [this.#containerWidth, 150],
                anchor: mod.UIAnchor.TopCenter,
                textAnchor: mod.UIAnchor.TopCenter,
                bgAlpha: 0,
                //bgColor: REDCOLOR,
                textLabel: MakeMessage(mod.stringkeys.titleLineOne),
            },
                {
                    // Experience Title Text:
                    type: "Text",
                    textSize: 72,
                    position: [0, 90, 0],
                    size: [this.#containerWidth, 150],
                    anchor: mod.UIAnchor.TopCenter,
                    textAnchor: mod.UIAnchor.TopCenter,
                    bgAlpha: 0,
                    //bgColor: REDCOLOR,
                    textLabel: MakeMessage(mod.stringkeys.titleLineTwo),
                }]
        });
        // lobby status text:
        this.#lobbyStatusText = ParseUI({
            type: "Text",
            parent: this.#rootWidget,
            textSize: 36,
            position: [0, 30, 0],
            size: [this.#containerWidth, 50],
            anchor: mod.UIAnchor.BottomCenter,
            textAnchor: mod.UIAnchor.Center,
            bgAlpha: 0,
            //bgColor: REDCOLOR,
            textLabel: MakeMessage(mod.stringkeys.waitingforplayersX, initialPlayerCount, 2),
        });
    }
}

function __asModVector(param: number[]|mod.Vector) {
    if (Array.isArray(param))
        return mod.CreateVector(param[0], param[1], param.length == 2 ? 0 : param[2]);
    else
        return param;
}

function __asModMessage(param: string|mod.Message) {
    if (typeof (param) === "string")
        return mod.Message(param);
    return param;
}

function __fillInDefaultArgs(params: UIParams) {
    if (!params.hasOwnProperty('name'))
        params.name = "";
    if (!params.hasOwnProperty('position'))
        params.position = mod.CreateVector(0, 0, 0);
    if (!params.hasOwnProperty('size'))
        params.size = mod.CreateVector(100, 100, 0);
    if (!params.hasOwnProperty('anchor'))
        params.anchor = mod.UIAnchor.TopLeft;
    if (!params.hasOwnProperty('parent'))
        params.parent = mod.GetUIRoot();
    if (!params.hasOwnProperty('visible'))
        params.visible = true;
    if (!params.hasOwnProperty('padding'))
        params.padding = (params.type == "Container") ? 0 : 8;
    if (!params.hasOwnProperty('bgColor'))
        params.bgColor = mod.CreateVector(0.25, 0.25, 0.25);
    if (!params.hasOwnProperty('bgAlpha'))
        params.bgAlpha = 0.5;
    if (!params.hasOwnProperty('bgFill'))
        params.bgFill = mod.UIBgFill.Solid;
}

function __setNameAndGetWidget(uniqueName: any, params: any) {
    let widget = mod.FindUIWidgetWithName(uniqueName) as mod.UIWidget;
    mod.SetUIWidgetName(widget, params.name);
    return widget;
}

const __cUniqueName = "----uniquename----";

function __addUIContainer(params: UIParams) {
    __fillInDefaultArgs(params);
    let restrict = params.teamId ?? params.playerId;
    if (restrict) {
        mod.AddUIContainer(__cUniqueName,
            __asModVector(params.position),
            __asModVector(params.size),
            params.anchor,
            params.parent,
            params.visible,
            params.padding,
            __asModVector(params.bgColor),
            params.bgAlpha,
            params.bgFill,
            restrict);
    } else {
        mod.AddUIContainer(__cUniqueName,
            __asModVector(params.position),
            __asModVector(params.size),
            params.anchor,
            params.parent,
            params.visible,
            params.padding,
            __asModVector(params.bgColor),
            params.bgAlpha,
            params.bgFill);
    }
    let widget = __setNameAndGetWidget(__cUniqueName, params);
    if (params.children) {
        params.children.forEach((childParams: any) => {
            childParams.parent = widget;
            __addUIWidget(childParams);
        });
    }
    return widget;
}

function __fillInDefaultTextArgs(params: UIParams) {
    if (!params.hasOwnProperty('textLabel'))
        params.textLabel = "";
    if (!params.hasOwnProperty('textSize'))
        params.textSize = 0;
    if (!params.hasOwnProperty('textColor'))
        params.textColor = mod.CreateVector(1, 1, 1);
    if (!params.hasOwnProperty('textAlpha'))
        params.textAlpha = 1;
    if (!params.hasOwnProperty('textAnchor'))
        params.textAnchor = mod.UIAnchor.CenterLeft;
}

function __addUIText(params: UIParams) {
    __fillInDefaultArgs(params);
    __fillInDefaultTextArgs(params);
    let restrict = params.teamId ?? params.playerId;
    if (restrict) {
        mod.AddUIText(__cUniqueName,
            __asModVector(params.position),
            __asModVector(params.size),
            params.anchor,
            params.parent,
            params.visible,
            params.padding,
            __asModVector(params.bgColor),
            params.bgAlpha,
            params.bgFill,
            __asModMessage(params.textLabel),
            params.textSize,
            __asModVector(params.textColor),
            params.textAlpha,
            params.textAnchor,
            restrict);
    } else {
        mod.AddUIText(__cUniqueName,
            __asModVector(params.position),
            __asModVector(params.size),
            params.anchor,
            params.parent,
            params.visible,
            params.padding,
            __asModVector(params.bgColor),
            params.bgAlpha,
            params.bgFill,
            __asModMessage(params.textLabel),
            params.textSize,
            __asModVector(params.textColor),
            params.textAlpha,
            params.textAnchor);
    }
    return __setNameAndGetWidget(__cUniqueName, params);
}

function __fillInDefaultImageArgs(params: any) {
    if (!params.hasOwnProperty('imageType'))
        params.imageType = mod.UIImageType.None;
    if (!params.hasOwnProperty('imageColor'))
        params.imageColor = mod.CreateVector(1, 1, 1);
    if (!params.hasOwnProperty('imageAlpha'))
        params.imageAlpha = 1;
}

function __addUIImage(params: UIParams) {
    __fillInDefaultArgs(params);
    __fillInDefaultImageArgs(params);
    let restrict = params.teamId ?? params.playerId;
    if (restrict) {
        mod.AddUIImage(__cUniqueName,
            __asModVector(params.position),
            __asModVector(params.size),
            params.anchor,
            params.parent,
            params.visible,
            params.padding,
            __asModVector(params.bgColor),
            params.bgAlpha,
            params.bgFill,
            params.imageType,
            __asModVector(params.imageColor),
            params.imageAlpha,
            restrict);
    } else {
        mod.AddUIImage(__cUniqueName,
            __asModVector(params.position),
            __asModVector(params.size),
            params.anchor,
            params.parent,
            params.visible,
            params.padding,
            __asModVector(params.bgColor),
            params.bgAlpha,
            params.bgFill,
            params.imageType,
            __asModVector(params.imageColor),
            params.imageAlpha);
    }
    return __setNameAndGetWidget(__cUniqueName, params);
}

function __fillInDefaultArg(params: any, argName: any, defaultValue: any) {
    if (!params.hasOwnProperty(argName))
        params[argName] = defaultValue;
}

function __fillInDefaultButtonArgs(params: any) {
    if (!params.hasOwnProperty('buttonEnabled'))
        params.buttonEnabled = true;
    if (!params.hasOwnProperty('buttonColorBase'))
        params.buttonColorBase = mod.CreateVector(0.7, 0.7, 0.7);
    if (!params.hasOwnProperty('buttonAlphaBase'))
        params.buttonAlphaBase = 1;
    if (!params.hasOwnProperty('buttonColorDisabled'))
        params.buttonColorDisabled = mod.CreateVector(0.2, 0.2, 0.2);
    if (!params.hasOwnProperty('buttonAlphaDisabled'))
        params.buttonAlphaDisabled = 0.5;
    if (!params.hasOwnProperty('buttonColorPressed'))
        params.buttonColorPressed = mod.CreateVector(0.25, 0.25, 0.25);
    if (!params.hasOwnProperty('buttonAlphaPressed'))
        params.buttonAlphaPressed = 1;
    if (!params.hasOwnProperty('buttonColorHover'))
        params.buttonColorHover = mod.CreateVector(1,1,1);
    if (!params.hasOwnProperty('buttonAlphaHover'))
        params.buttonAlphaHover = 1;
    if (!params.hasOwnProperty('buttonColorFocused'))
        params.buttonColorFocused = mod.CreateVector(1,1,1);
    if (!params.hasOwnProperty('buttonAlphaFocused'))
        params.buttonAlphaFocused = 1;
}

function __addUIButton(params: UIParams) {
    __fillInDefaultArgs(params);
    __fillInDefaultButtonArgs(params);
    let restrict = params.teamId ?? params.playerId;
    if (restrict) {
        mod.AddUIButton(__cUniqueName,
            __asModVector(params.position),
            __asModVector(params.size),
            params.anchor,
            params.parent,
            params.visible,
            params.padding,
            __asModVector(params.bgColor),
            params.bgAlpha,
            params.bgFill,
            params.buttonEnabled,
            __asModVector(params.buttonColorBase), params.buttonAlphaBase,
            __asModVector(params.buttonColorDisabled), params.buttonAlphaDisabled,
            __asModVector(params.buttonColorPressed), params.buttonAlphaPressed,
            __asModVector(params.buttonColorHover), params.buttonAlphaHover,
            __asModVector(params.buttonColorFocused), params.buttonAlphaFocused,
            restrict);
    } else {
        mod.AddUIButton(__cUniqueName,
            __asModVector(params.position),
            __asModVector(params.size),
            params.anchor,
            params.parent,
            params.visible,
            params.padding,
            __asModVector(params.bgColor),
            params.bgAlpha,
            params.bgFill,
            params.buttonEnabled,
            __asModVector(params.buttonColorBase), params.buttonAlphaBase,
            __asModVector(params.buttonColorDisabled), params.buttonAlphaDisabled,
            __asModVector(params.buttonColorPressed), params.buttonAlphaPressed,
            __asModVector(params.buttonColorHover), params.buttonAlphaHover,
            __asModVector(params.buttonColorFocused), params.buttonAlphaFocused);
    }
    return __setNameAndGetWidget(__cUniqueName, params);
}

function HideAllLobbyUI() {
    console.log("Hide lobby UI");
    GFPlayer.playerInstances.forEach((player) => {
        let gfPlayer = GFPlayer.get(player);
        if (!gfPlayer)
            return;
        gfPlayer.lobbyUI?.close();
    });
}

function MakeMessage(message: string, ...args: any[]) {
    switch (args.length) {
        case 0:
            return mod.Message(message);
        case 1:
            return mod.Message(message, args[0]);
        case 2:
            return mod.Message(message, args[0], args[1]);
        default:
            return mod.Message(message, args[0], args[1], args[2]);
    }
}

function __addUIWidget(params: UIParams) {
    if (params == null)
        return undefined;
    if (params.type == "Container")
        return __addUIContainer(params);
    else if (params.type == "Text")
        return __addUIText(params);
    else if (params.type == "Image")
        return __addUIImage(params);
    else if (params.type == "Button")
        return __addUIButton(params);
    return undefined;
}

export function ParseUI(...params: any[]) {
    let widget: mod.UIWidget|undefined;
    for (let a = 0; a < params.length; a++) {
        widget = __addUIWidget(params[a] as UIParams);
    }
    return widget;
}

async function UpdateMessages() {
    if (messageTime > 0) {
        messageTime--;
        if (messageTime <= 0) {
            HideAllMessageUI();
            messageTime = 0;
        }
    }
}

function UpdateAllLobbyUI() {

    GFPlayer.playerInstances.forEach(player => {
        let gfPlayer = GFPlayer.get(player);
        if (!gfPlayer)
            return;
        gfPlayer.lobbyUI?.refresh();
    });
}

  function MessageAllUI(message: mod.Message, textColor: number[]) {
    GFPlayer.playerInstances.forEach(player => {
        let gfPlayer = GFPlayer.get(player);
        if (!gfPlayer)
        {
            return;
        }
        if (gfPlayer.messageUI?.isOpen()) {
            gfPlayer.messageUI.refresh(message);
        }
        else {
            gfPlayer.messageUI?.open(message, textColor);
        }
    });
    messageTime = messageRemainTime;
}

function HideAllMessageUI() {
    console.log("Hide all message UI");
    GFPlayer.playerInstances.forEach(player => {
        let gfPlayer = GFPlayer.get(player);
        if (!gfPlayer)
            return;
        gfPlayer.messageUI?.close();
    });
}

function CleanUp() {
    GFPlayer.playerInstances.forEach(player => {
        let gfPlayer = GFPlayer.get(player);
        if (gfPlayer) {
            gfPlayer.destroyUI();
        }
    });
}

function UpdateScoreUI(player: mod.Player)
{
    let gfPlayer = GFPlayer.get(player);

    if(gfPlayer)
    {
        gfPlayer.scoreUI?.refresh();
    }
}

//#endregion