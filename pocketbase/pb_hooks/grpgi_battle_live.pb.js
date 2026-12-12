onBootstrap(function(e){return require(__hooks+'/grpgi_battle_live.js').bootstrap(e);});
routerAdd('POST','/api/grpgi/auth-v212/battle-live/publish',function(e){return require(__hooks+'/grpgi_battle_live.js').publish(e);});
routerAdd('POST','/api/grpgi/auth-v212/battle-live/pull',function(e){return require(__hooks+'/grpgi_battle_live.js').pull(e);});
routerAdd('POST','/api/grpgi/auth-v212/battle-live/media',function(e){return require(__hooks+'/grpgi_battle_live.js').media(e);});
