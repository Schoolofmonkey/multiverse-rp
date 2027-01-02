// Maintain the Linux copy. Run node tools/check_scene_clock.cjs --sync to refresh the Windows copy.
const MULTIVERSE_SCENE_CLOCK = (() => {
    const SCENE_PROMPT_START='[SCENE HEADER] Start with scene values in this format';
    const SCENE_FIELDS=['time','date','location','weather'];
    const SCENE_EMPTY_FIELD=/^(?:[-—–]+|unchanged|unknown(?: time| date| location| weather)?|time|date|location|weather)?$/i;
    const SCENE_CLOCK=/^(\d{1,2})(?::([0-5]\d))?\s*([ap])\.?m\.?$/i;
    const CALENDAR_NUMBERS=['one','two','three','four','five','six','seven','eight','nine','ten','eleven','twelve'];
    const CALENDAR_SKIP=new RegExp(`^\\s*\\*{0,3}\\s*([1-9]\\d{0,2}|an?|${CALENDAR_NUMBERS.join('|')})[ \\t]+(day|week|month|year)s?[ \\t]+later\\b`,'i');
    const SCENE_WEATHER_CUES=[
        [/\b(?:thunder rumbles|lightning flashes|thunderstorm)\b/i,'Thunderstorms'],
        [/\b(?:drizzl(?:e|es|ing)|light rain)\b/i,'Drizzle'],
        [/\b(?:raindrops|raining|rain (?:falls|lashes|hits|beats|pours|patters))\b/i,'Rain'],
        [/\b(?:snowing|snowflakes|snow falls)\b/i,'Snow'],
        [/\b(?:overcast|dark clouds overhead)\b/i,'Overcast'],
        [/\b(?:fog rolls|fog hangs|foggy)\b/i,'Foggy'],
        [/\b(?:clear skies|cloudless sky)\b/i,'Clear'],
        [/\b(?:sunlight|sunshine|catches the sun|the sun (?:beats|shines))\b/i,'Sunny']
    ];
    const SCENE_DATE_FORMAT=new Intl.DateTimeFormat('en-US',{
        timeZone:'UTC',weekday:'long',year:'numeric',month:'long',day:'numeric'
    });
    const SCENE_TIME_FORMAT=new Intl.DateTimeFormat('en-US',{
        timeZone:'UTC',hour:'numeric',minute:'2-digit',hour12:true
    });
    function takeSceneHeader(text){
        const match=text.match(/^\s*\*{0,3}\[\s*(?:🕰️?|⏰|🕒)\s*([^\]\r\n]{0,320})\]\*{0,3}/u);
        if(!match)return {fields:{},body:text};
        const fields={};
        for(const [index,part] of match[1].split('|').slice(0,4).entries()){
            const value=part.trim();
            let field=SCENE_FIELDS[index];
            if(/^📍/u.test(value))field='location';
            else if(/^(?:🗓️?|📅|📆)/u.test(value))field='date';
            else if(index>1&&fields.location)field='weather';
            const detail=value.replace(/^(?:🗓️?|📅|📆|📍)\s*/u,'').trim();
            if(detail.length<=100&&!SCENE_EMPTY_FIELD.test(detail)){
                fields[field]=detail;
            }
        }
        const date=sceneDateStamp(fields.date);
        if(Number.isFinite(date))fields.date=SCENE_DATE_FORMAT.format(date);
        else if(sceneDayNumber(fields.date))fields.date='Day '+sceneDayNumber(fields.date);
        else delete fields.date;
        if(fields.time&&!Number.isFinite(sceneClockWindow(fields.time)[0]))delete fields.time;
        return {fields,body:text.slice(match[0].length).trimStart()};
    }

    function sceneNarration(text){
        return text.replace(/"[^"\n]*"|“[^”\n]*”/g,'');
    }
    function narratedSceneLocation(text,openingScenario=''){
        const narration=sceneNarration(text);
        const label=narration.match(/^\s*\*{0,3}(?:current location|location|setting):\s*([^\n*|\]]{1,100})/im);
        if(label&&!SCENE_EMPTY_FIELD.test(label[1].trim()))return label[1].trim();
        const transitions=narration.matchAll(/\b(?:steps?|walks?|ducks?|climbs?|gets?|go(?:es)?|heads?|emerges?)\s+(into|through|out of)\s+(?:the |a |an )?(passenger (?:seat|side)|driver(?:'s|’s)? seat|car|truck|prison exit|public exit|main entrance|parking lot|kitchen|living room|bedroom|foyer|hallway|garage|lobby|apartment)\b/gi);
        const transition=Array.from(transitions).at(-1);
        if(!transition)return '';
        const direction=transition[1].toLowerCase(),latest=transition[2].toLowerCase();
        if(/^(?:passenger|driver|car$)/.test(latest))return direction==='out of'?'Outside the car':'Inside the car';
        if(/^(?:prison|public) exit$/.test(latest)){
            // A card can name the venue while its opening greeting just says "the prison exit".
            const facility=openingScenario.match(/\b(?:prison|public) exit of ([A-Z][\w’'-]*(?: [A-Z][\w’'-]*){1,8})\b/);
            if(facility)return facility[1]+' — public exit';
        }
        return direction==='out of'?'Outside the '+latest:latest[0].toUpperCase()+latest.slice(1);
    }
    function narratedSceneWeather(text){
        const narration=sceneNarration(text);
        const label=narration.match(/^\s*\*{0,3}(?:current weather|weather):\s*([^\n*|\]]{1,100})/im);
        if(label&&!SCENE_EMPTY_FIELD.test(label[1].trim()))return label[1].trim();
        const condition=SCENE_WEATHER_CUES.find(([pattern])=>pattern.test(narration))?.[1];
        const temperature=narration.match(/-?\d{1,3}(?:\.\d+)?\s*°\s*[CF]\b/i)?.[0];
        return [condition,temperature].filter(Boolean).join(', ');
    }
    function narratedDaybreak(narration){
        const firstLight=/(?:^|[.!?\n])\s*\**\s*(?:the )?(?:(?:first )?(?:(?:gray|grey|pale|faint|soft) )?light of dawn|dawn light|morning light)\s+(?:(?:starts?|begins?|started|began) to\s+)?(?:creeps?|crept|spills?|spilled|filters?|filtered)\b/i;
        const sunrise=/(?:^|[.!?\n])\s*\**\s*(?:the sun (?:rises|rose|is rising|comes up|came up)\b|(?:dawn|daybreak) (?:breaks|broke|arrives|arrived)(?=\s*(?:[,.!?*]|$)|\s+(?:at|over|through|across)\b))/i;
        const watching=/(?:^|[.!?,;*\n])\s*(?:(?:hours? pass(?:es|ed)?|time pass(?:es|ed)?)\s+(?:as|while)\s+)?(?:I|we|he|she|they)\s+(?:watch(?:es|ed)?|see(?:s)?|saw)\s+(?:the sun (?:rise|rising|come up)|the sunrise)\b/i;
        return firstLight.test(narration)||sunrise.test(narration)||watching.test(narration);
    }
    function narratedSceneTime(text){
        const timeExpression=String.raw`(?:\d{1,2}(?::[0-5]\d)?\s*[ap]\.?m\.?|(?:[01]?\d|2[0-3]):[0-5]\d|(?:almost|nearly|just before|after|just after|past) midnight|late at night|late night|early morning|morning|afternoon|evening|night|noon|midnight)`;
        const sceneLead=new RegExp(String.raw`^\s*\*{0,3}(?:(?:current time|time):\s*|it(?:['’]s| is)\s+)?(${timeExpression})(?=$|[\s.,!?*])`,'i');
        const clockReading=new RegExp(String.raw`\b(?:(?:glances?|looks?|checks?)(?:\s+(?:at|up at|towards?))?\s+(?:the\s+)?(?:[\w'-]+\s+){0,4}clock|clock\s+(?:reads|shows|says))[^\r\n]{0,70}?\b(${timeExpression})(?=$|[\s.,!?*"”])`,'i');
        const narration=sceneNarration(text);
        const lead=sceneLead.exec(narration)?.[1];
        const reading=clockReading.exec(text)?.[1];
        const raw=Number.isFinite(sceneClockMinutes(lead))?lead:reading||(narratedDaybreak(narration)?'dawn':lead);
        if(!raw)return '';
        const minutes=sceneClockMinutes(raw);
        if(Number.isFinite(minutes))return SCENE_TIME_FORMAT.format(minutes*60000);
        const wording=raw.toLowerCase();
        if(/^(?:almost|nearly|just before) midnight$/.test(wording))return 'Almost midnight';
        if(/^(?:after|just after|past) midnight$/.test(wording))return 'After midnight';
        return wording.startsWith('late')?'Late night':wording[0].toUpperCase()+wording.slice(1);
    }
    function openingSceneLocation(scenario,greeting){
        const venue=/(?:\b(?:at|inside|in)\s+(?:a|an|the)\s+|\b(?=closed diner\b))((?:[\p{L}’'-]+\s+){0,4}(?:diner|café|cafe|laundromat|restaurant|bar|pub|motel|hotel|library|apartment|house|kitchen|office|shop|parking lot))\b/iu;
        const match=scenario.match(venue)||greeting.match(venue);
        const location=match?.[1].trim();
        return location?location[0].toUpperCase()+location.slice(1):'';
    }
    function sceneFromHistory(history,openingScenario,messageText){
        // A legacy blank-location/noon/clear header came from the old default.
        const scene={};
        let earlierDate=false;
        for(let i=history.length-1;i>=0&&SCENE_FIELDS.some(field=>!scene[field]);i--){
            const message=history[i];
            if((message.role!=='assistant'&&message.role!=='user')||typeof message.text!=='string')continue;
            const {fields,body}=takeSceneHeader(messageText(message));
            if(message.role==='assistant'&&fields.time==='12:00 PM'&&!fields.location&&fields.weather==='Clear'){
                delete fields.time;
                delete fields.weather;
            }
            const current=message.role==='assistant'?recoverSceneDaybreak(fields,body):fields;
            if(scene.date&&current.date&&scene.date!==current.date)earlierDate=true;
            for(const field of SCENE_FIELDS){
                if(field!=='time'||!earlierDate)scene[field]||=current[field];
            }
            if(!earlierDate)scene.time||=narratedSceneTime(body);
            scene.location||=narratedSceneLocation(body,i===0?openingScenario:'');
            scene.weather||=narratedSceneWeather(body);
        }
        const {fields,body}=takeSceneHeader(openingScenario);
        for(const field of SCENE_FIELDS){
            if(field!=='time'||!earlierDate)scene[field]||=fields[field];
        }
        if(!earlierDate)scene.time||=narratedSceneTime(body);
        scene.location||=openingSceneLocation(body,history[0]?.role==='assistant'?history[0].text||'':'');
        scene.weather||=narratedSceneWeather(body);
        return scene;
    }
    function formatSceneHeader({time,date,location,weather}){
        return `*[🕰️ ${sceneClockLabel(time)||'—'} | 🗓️ ${date||'—'} | 📍 ${location||'—'} | ${weather||'—'}]*`;
    }
    function sceneClockMinutes(time){
        const twentyFourHour=time?.match(/^([01]?\d|2[0-3]):([0-5]\d)$/);
        if(twentyFourHour)return Number(twentyFourHour[1])*60+Number(twentyFourHour[2]);
        const match=time?.match(SCENE_CLOCK);
        if(!match||Number(match[1])<1||Number(match[1])>12)return NaN;
        return (Number(match[1])%12+(match[3].toLowerCase()==='p'?12:0))*60+Number(match[2]||0);
    }
    function sceneDateStamp(date){
        const value=date?.replace(/(\d)(?:st|nd|rd|th)\b/gi,'$1');
        if(!value||!/\b\d{4}\b/.test(value)||!/\b\d{1,2}\b/.test(value))return NaN;
        return Date.parse(value+' UTC');
    }
    function sceneDayNumber(date){
        const day=Number(date?.match(/^Day ([1-9]\d{0,6})$/i)?.[1]);
        return Number.isFinite(day)?day:0;
    }
    function advanceSceneDate(date,days){
        const day=sceneDayNumber(date);
        if(day)return 'Day '+Math.max(1,day+days);
        const stamp=sceneDateStamp(date);
        return Number.isFinite(stamp)?SCENE_DATE_FORMAT.format(stamp+days*86400000):undefined;
    }
    function calendarSkipDate(date,amount,unit){
        if(unit==='day'||unit==='week')return advanceSceneDate(date,amount*(unit==='week'?7:1));
        const stamp=sceneDateStamp(date);
        if(!Number.isFinite(stamp))return;
        const target=new Date(stamp);
        const day=target.getUTCDate();
        target.setUTCDate(1);
        target.setUTCMonth(target.getUTCMonth()+amount*(unit==='year'?12:1));
        const monthEnd=new Date(target);
        monthEnd.setUTCMonth(monthEnd.getUTCMonth()+1,0);
        target.setUTCDate(Math.min(day,monthEnd.getUTCDate()));
        return SCENE_DATE_FORMAT.format(target);
    }
    function statedSceneDate(text){
        const narration=sceneNarration(text);
        const labelled=narration.match(/^\s*\*{0,3}(?:(?:scene date|release date|date)\s*:\s*|today is\s+)([^\n*|.!?]{1,90})/im);
        const leading=narration.match(/^\s*\*{0,3}((?:(?:Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday),?\s+)?(?:January|February|March|April|May|June|July|August|September|October|November|December)\s+\d{1,2}(?:st|nd|rd|th)?,?\s+\d{4}|\d{4}-\d{2}-\d{2})(?=[\s,.!?:*—–-]|$)/i);
        const date=sceneDateStamp(labelled?.[1].trim()||leading?.[1]);
        return Number.isFinite(date)?SCENE_DATE_FORMAT.format(date):undefined;
    }
    function sceneClockWindow(time){
        const minutes=sceneClockMinutes(time);
        if(Number.isFinite(minutes))return [minutes,minutes,minutes];
        const wording=time?.toLowerCase()||'';
        if(/^(?:almost|nearly|just before) midnight$/.test(wording))return [1380,1439,1435];
        if(/^(?:after|just after|past) midnight$/.test(wording))return [0,59,5];
        if(/^late (?:at )?night$/.test(wording))return [1320,1439,1380];
        if(wording==='dawn')return [240,479,360];
        if(/^early morning$/.test(wording))return [0,719,420];
        const daypart=wording.match(/\b(midnight|morning|noon|afternoon|evening|night)\b/)?.[1];
        // The third value is a clock time to use when the story gives only a daypart.
        const dayparts={midnight:[0,0,0],morning:[0,719,540],noon:[720,720,720],
            afternoon:[720,1079,900],evening:[1080,1259,1140],night:[1260,1439,1320]};
        return dayparts[daypart]||[NaN,NaN,NaN];
    }
    function sceneClockLabel(time){
        const minutes=sceneClockWindow(time)[2];
        return Number.isFinite(minutes)?SCENE_TIME_FORMAT.format(minutes*60000):'';
    }
    function recoverSceneDaybreak(fields,body){
        const before=sceneClockWindow(fields.time)[2];
        const [dawnStart]=sceneClockWindow('Dawn');
        // Older replies can still have a timestamp from before the narrated daybreak.
        if(!(before<dawnStart||before>=12*60)||narratedSceneTime(body)!=='Dawn')return fields;
        return {...fields,time:sceneClockLabel('Dawn'),
            date:before>=12*60?advanceSceneDate(fields.date,1):fields.date};
    }
    function displaySceneClock(text){
        const {fields,body}=takeSceneHeader(text);
        if(!fields.time)return text;
        const current=recoverSceneDaybreak(fields,body);
        if(current!==fields)return formatSceneHeader(current)+'\n\n'+body;
        const clock=sceneClockLabel(fields.time);
        if(clock===fields.time)return text;
        return text.slice(0,text.length-body.length).replace(fields.time,clock)+body;
    }
    function advanceSceneTime(scene,offset){
        const minutes=sceneClockWindow(scene.time)[2];
        if(!Number.isFinite(minutes))return {};
        const elapsed=minutes+offset;
        return {time:SCENE_TIME_FORMAT.format(elapsed*60000),date:advanceSceneDate(scene.date,Math.floor(elapsed/1440))};
    }
    function elapsedSceneTime(text,scene){
        const elapsed=sceneNarration(text).match(/(?:^|[\n.,;!?*]\s*)(\d{1,3})\s*(seconds?|minutes?|hours?)\s+(?:later|pass(?:es|ed)?)(?=$|[\s.,;!?*])/i);
        if(!elapsed)return {};
        const unit=elapsed[2].toLowerCase()[0];
        const minutes=Number(elapsed[1])*(unit==='h'?60:unit==='s'?1/60:1);
        return advanceSceneTime(scene,minutes);
    }
    function playerSceneTime(text,scene){
        const explicitHeader=takeSceneHeader(text).fields;
        if(Object.keys(explicitHeader).length)return explicitHeader;
        const statedDate=statedSceneDate(text);
        const narrative=sceneNarration(text);
        const skip=narrative.match(CALENDAR_SKIP);
        if(skip){
            const [,number,unit]=skip;
            const wordAmount=CALENDAR_NUMBERS.indexOf(number.toLowerCase())+1;
            const amount=Number(number)||wordAmount||1;
            const afterSkip=narrative.slice(skip[0].length).replace(/^[\s,.:;!?*—–-]+/,'');
            const timeText=afterSkip.replace(/^(?:at|it(?:['’]s| is) now)\s+/i,'');
            return {
                calendarSkip:skip[0].trim().replace(/^\*+\s*/,''),
                date:statedDate||statedSceneDate(afterSkip)||calendarSkipDate(scene.date,amount,unit.toLowerCase()),
                time:narratedSceneTime(timeText)||null
            };
        }
        const nextDay=narrative.match(/(?:^|[\n.!?*]\s*)(?:the )?(?:next|following) (morning|afternoon|evening|day)\b/i);
        if(nextDay){
            const daypart=nextDay[1].toLowerCase();
            return {
                time:daypart==='day'?null:daypart[0].toUpperCase()+daypart.slice(1),
                date:statedDate||advanceSceneDate(scene.date,1)
            };
        }
        const elapsed=elapsedSceneTime(text,{...scene,date:statedDate||scene.date});
        if(elapsed.time)return elapsed;
        const stated=narrative.match(/(?:^|[\n.!?*]\s*|[,;—–]\s*(?=(?:it['’]s|it is|the time is) now\b))(?:it(?:’s|'s| is)|the time is)(?: now)?\s+(\d{1,2}(?::[0-5]\d)?\s*[ap]\.?m\.?)(?=\s|$|[,.!?*])/i);
        const statedTime=sceneClockLabel(stated?.[1])||narratedSceneTime(text);
        if(statedTime==='Dawn'&&sceneClockWindow(scene.time)[2]>=720){
            return {time:'Dawn',date:statedDate||advanceSceneDate(scene.date||'Day 1',1)};
        }
        if(statedTime)return {time:statedTime,date:statedDate};
        if(/\b(?:disappear(?:s|ed)?|vanish(?:es|ed)?|head(?:s|ed)?|drive(?:s|n)?|drove|walk(?:s|ed)?|step(?:s|ped)?)\s+into the night\b|(?:^|[\n.!?*]\s*)night (?:falls|has fallen)\b/i.test(narrative)){
            return {time:'Night',date:statedDate||scene.date};
        }
        return statedDate?{date:statedDate}:{};
    }
    // Older saves can carry the previous scene's date or time through a jump.
    // Project corrections for display and model context without rewriting saved
    // messages, IDs, checkpoints or the exported transcript.
    const recovered=new WeakMap();
    function sceneMessageText(message){
        const entry=recovered.get(message);
        return entry&&entry.original===message.text?entry.text:message.text;
    }
    // A sequence of readings on a clock or phone is stronger evidence than
    // the offset from an old evening header. Only use it in the recovered morning.
    function morningReading(body){
        const narration=sceneNarration(body);
        const ticks=narration.match(/\b(?:clock|time) (?:ticks?|ticking) (?:past|by)[.:]\s*((?:\d{1,2}:[0-5]\d[.,]\s*){2,})/i);
        if(!ticks)return '';
        const readings=ticks[1].match(/\d{1,2}:[0-5]\d/g).map(sceneClockMinutes);
        if(!readings.every((v,i)=>v>=240&&v<720&&(!i||v>readings[i-1])))return '';
        const later=narration.slice(ticks.index+ticks[0].length);
        const extra=/(?:^|\n)\s*\**Another half[- ]hour[.!]/i.test(later)?30:0;
        return SCENE_TIME_FORMAT.format((readings.at(-1)+extra)*60000);
    }
    function prepareSceneHistory(history){
        const dawn=sceneClockWindow('Dawn')[2];
        let previous={},player='',staleClock,staleCalendarDate;
        for(const m of history){
            if(typeof m?.text!=='string')continue;
            if(m.role==='user'){player=m.text;continue;}
            if(m.role!=='assistant')continue;
            recovered.delete(m);
            const {fields,body}=takeSceneHeader(m.text);
            const cue=player&&(CALENDAR_SKIP.test(player)||/(?:sun|dawn|daybreak|morning light|now\b)/i.test(player)||staleClock||staleCalendarDate)
                ?playerSceneTime(player,previous):{};
            const statedNow=/\b(?:it['’]s|it is|the time is) now\b/i.test(player);
            player='';
            if(cue.calendarSkip){
                staleClock=undefined;
                const followedOldDate=!fields.date||fields.date===previous.date||fields.date===staleCalendarDate;
                staleCalendarDate=undefined;
                if(cue.date&&followedOldDate&&fields.date!==cue.date){
                    const corrected=sceneAfterCalendarSkip(previous,fields,body,cue);
                    const text=formatSceneHeader(corrected)+(body?'\n\n'+body:'');
                    recovered.set(m,{original:m.text,text});
                    staleCalendarDate=fields.date;
                    previous=corrected;
                    continue;
                }
            }else if(staleCalendarDate){
                const crossedMidnight=sceneClockMinutes(previous.time)>=1320&&sceneClockMinutes(fields.time)<360;
                const followsOldClock=fields.date===staleCalendarDate||
                    (crossedMidnight&&fields.date===advanceSceneDate(staleCalendarDate,1));
                if(followsOldClock){
                    const date=cue.date||(crossedMidnight?advanceSceneDate(previous.date,1):previous.date);
                    const corrected={...fields,date,time:cue.time||fields.time};
                    const text=formatSceneHeader(corrected)+(body?'\n\n'+body:'');
                    recovered.set(m,{original:m.text,text});
                    staleCalendarDate=fields.date;
                    previous=corrected;
                    continue;
                }
                staleCalendarDate=undefined;
            }
            const minute=sceneClockMinutes(fields.time);
            if(!fields.date||!Number.isFinite(minute)){staleClock=undefined;previous=fields;continue;}
            if(cue.time==='Dawn'&&previous.date===fields.date&&cue.date&&cue.date!==fields.date&&
                minute>=1080&&sceneClockWindow(previous.time)[2]>=1080){
                staleClock={date:fields.date,nextDate:cue.date,minute,offset:minute-dawn};
            }
            let continuous=minute;
            if(staleClock){
                // The old evening clock can cross midnight before the saved
                // headers catch up to the sunrise. Stop once they reach dawn.
                const wraps=fields.date===staleClock.nextDate&&minute<dawn&&staleClock.minute>=1320;
                if(wraps)continuous+=1440;
                const oldEvening=fields.date===staleClock.date&&minute>=1080;
                const matchesPlayer=sceneClockMinutes(cue.time)===minute&&(!cue.date||cue.date===fields.date);
                if((!oldEvening&&!wraps)||continuous<staleClock.minute||matchesPlayer)staleClock=undefined;
            }
            const explicit=statedNow&&Number.isFinite(sceneClockMinutes(cue.time))&&sceneClockMinutes(cue.time)!==minute&&
                fields.time===previous.time&&fields.date===previous.date;
            if(staleClock||explicit){
                fields.date=cue.date||staleClock?.nextDate||fields.date;
                if(staleClock){
                    staleClock.minute=continuous;
                    const reading=!cue.time&&morningReading(body);
                    if(reading)staleClock.offset=continuous-sceneClockMinutes(reading);
                    fields.time=SCENE_TIME_FORMAT.format((continuous-staleClock.offset)*60000);
                }
                fields.time=cue.time||fields.time;
                const text=formatSceneHeader(fields)+(body?'\n\n'+body:'');
                recovered.set(m,{original:m.text,text});
                if(cue.time&&cue.time!=='Dawn')staleClock=undefined;
            }
            previous=fields;
        }
    }
    function sceneHeaderReminder(previous,cue){
        const {calendarSkip,...sceneCue}=cue;
        const current={...previous,...sceneCue,date:calendarSkip?cue.date:cue.date||previous.date};
        const cueText=Object.values(sceneCue).filter(Boolean).join(' | ');
        let dateRule='Establish a plausible in-world calendar date (weekday, month day, year). Use any date established in the story. When the setting is deliberately undated, use Day 1.';
        if(sceneDayNumber(current.date)){
            dateRule='The supplied story day is provisional. Establish a plausible calendar date (weekday, month day, year) for the current scene, even if no exact date was given. When the setting is deliberately undated, keep the supplied story day and advance it at midnight.';
        }else if(current.date){
            dateRule='Keep the supplied date. When a scene naturally crosses midnight, advance by one calendar day.';
        }else if(calendarSkip){
            dateRule='Choose a calendar date or story day that reflects the elapsed time since the previous scene.';
        }
        const timeRule=current.time
            ?'The supplied time is the starting point for this reply. Advance it as time passes in the scene.'
            :calendarSkip?'Choose a plausible clock time for the new scene after the skip.'
                :'Choose a plausible clock time from the opening scene, activities and latest player turn.';
        const elapsedRule=calendarSkip
            ?`The player advanced the story with "${calendarSkip}". ${current.date?'The supplied date already includes that skip.':'Choose a date that fits the elapsed time and the story calendar.'}`
            :'Apply any elapsed time given by the player once.';
        return {
            role:'system',
            content:SCENE_PROMPT_START+', then write the reply on a new line. '+dateRule+' '+timeRule+
                ' '+elapsedRule+' Write the time as H:MM AM or PM. Carry place and weather forward as the scene progresses. Fill 📍 with the current place, using the narration or card opening. If there is no proper name, describe the place briefly, such as Inside the car. Fill the last field with the outdoor weather. Use established conditions, including inside buildings and cars. Leave the weather blank when the scene supplies no clue. Keep plans and memories separate from the current scene.\n'+formatSceneHeader(current)+
                (cueText?'\nUse these details from the latest player turn: '+cueText:'')
        };
    }
    function sceneClockStalled(history,scene,messageText){
        const minute=sceneClockWindow(scene.time)[2];
        if(!Number.isFinite(minute))return false;
        let repeated=0;
        for(let index=history.length-1;index>=0;index--){
            const message=history[index];
            if(message.role!=='assistant'||typeof message.text!=='string')continue;
            const {fields}=takeSceneHeader(messageText(message));
            if(fields.date!==scene.date||sceneClockWindow(fields.time)[2]!==minute)return false;
            if(++repeated===3)return true;
        }
        return false;
    }
    function sceneAfterCalendarSkip(previous,fields,body,cue){
        const newTime=narratedSceneTime(body)||fields.weather?.match(/\b(?:early morning|morning|afternoon|evening|night|noon|midnight)\b/i)?.[0];
        const minute=sceneClockMinutes(fields.time);
        const [start,end]=sceneClockWindow(newTime);
        const copiedClock=!!fields.time&&fields.date===previous.date&&minute===sceneClockMinutes(previous.time);
        const time=copiedClock||(newTime&&!(minute>=start&&minute<=end))?newTime:fields.time;
        return {
            time:cue.time||time,date:cue.date||fields.date||statedSceneDate(body),
            location:cue.location||fields.location||narratedSceneLocation(body)||previous.location,
            weather:cue.weather||fields.weather||narratedSceneWeather(body)
        };
    }
    function sceneReplyText(text,previous,cue,clockStalled){
        const {fields,body}=takeSceneHeader(text);
        const storyText=stripSceneHeaders(body);
        if(cue.calendarSkip){
            const scene=sceneAfterCalendarSkip(previous,fields,storyText,cue);
            return {text:formatSceneHeader(scene)+(storyText.trim()?'\n\n'+storyText:''),body:storyText};
        }
        const previousDate=previous.date||(previous.time||previous.location?'Day 1':undefined);
        const priorCalendarDate=sceneDayNumber(previousDate)?undefined:previousDate;
        const replyCalendarDate=sceneDayNumber(fields.date)?undefined:fields.date;
        const scene={...previous,...fields,
            date:cue.date||priorCalendarDate||replyCalendarDate||statedSceneDate(storyText)||previousDate||fields.date};
        const narratedTime=narratedSceneTime(storyText);
        const [narratedStart,narratedEnd]=sceneClockWindow(narratedTime);
        const exactNarration=Number.isFinite(narratedStart)&&narratedStart===narratedEnd;
        const elapsed=cue.time===undefined&&!exactNarration?elapsedSceneTime(storyText,{...previous,date:previousDate}):{};
        if(narratedTime){
            const [start,end]=sceneClockWindow(narratedTime);
            const [headerStart,headerEnd]=sceneClockWindow(fields.time);
            if(!fields.time||headerEnd<start||headerStart>end||!Number.isFinite(sceneClockMinutes(fields.time))){
                scene.time=narratedTime;
            }
        }
        if(!Number.isFinite(sceneClockMinutes(scene.time))&&scene.date===previous.date){
            const established=sceneClockMinutes(previous.time);
            const [start,end]=sceneClockWindow(scene.time);
            if(established>=start&&established<=end)scene.time=previous.time;
        }
        scene.location=fields.location||narratedSceneLocation(body)||previous.location;
        scene.weather=fields.weather||narratedSceneWeather(body)||previous.weather;
        if(elapsed.time){
            scene.time=elapsed.time;
            if(elapsed.date&&(!sceneDayNumber(elapsed.date)||sceneDayNumber(scene.date)))scene.date=elapsed.date;
        }
        for(const field of SCENE_FIELDS)if(cue[field])scene[field]=cue[field];
        if(cue.time===null&&!fields.time&&!narratedTime)delete scene.time;
        if(!scene.date&&(scene.time||scene.location))scene.date='Day 1';
        const before=sceneClockWindow(previous.time)[2], after=sceneClockWindow(scene.time)[2];
        const [dawnStart,dawnEnd]=sceneClockWindow('Dawn');
        const overnightDawn=before>=12*60&&after>=dawnStart&&after<=dawnEnd&&
            (narratedTime==='Dawn'||cue.time==='Dawn'||narratedDaybreak(sceneNarration(storyText)));
        if(!cue.date&&!elapsed.date&&previousDate&&scene.date===previousDate&&((before>=22*60&&after<6*60)||overnightDawn)){
            scene.date=advanceSceneDate(previousDate,1);
        }
        if(cue.time===undefined&&scene.date===previousDate&&after<before)scene.time=previous.time;
        if(clockStalled&&storyText.trim()&&cue.time===undefined&&!cue.date&&!elapsed.time&&!exactNarration&&
            scene.date===previousDate&&sceneClockWindow(scene.time)[2]===before){
            // The model can echo the prompt timestamp indefinitely. Use a minute for an untimed turn.
            const next=advanceSceneTime(scene,1);
            if(next.time)Object.assign(scene,next);
        }
        return {text:formatSceneHeader(scene)+(storyText.trim()?'\n\n'+storyText:''),body:storyText};
    }
    function openingStoryGreeting(character,messageText){
        const text=character.firstMes;
        const scenario=character.scenario||'';
        const greeting=takeSceneHeader(text);
        const scene={...sceneFromHistory([{role:'assistant',text}],scenario,messageText),...recoverSceneDaybreak(greeting.fields,greeting.body)};
        scene.date||=statedSceneDate(greeting.body)||statedSceneDate(scenario);
        if(!SCENE_FIELDS.some(field=>scene[field]))return greeting.body;
        scene.date||='Day 1';
        return formatSceneHeader(scene)+(greeting.body?'\n\n'+greeting.body:'');
    }
    function stripSceneHeaders(text){
        for(let body=takeSceneHeader(text).body;body!==text;body=takeSceneHeader(text).body)text=body;
        return text;
    }

    return {
        SCENE_PROMPT_START, displaySceneClock, narratedSceneLocation, narratedSceneWeather,
        openingStoryGreeting, playerSceneTime, prepareSceneHistory, sceneMessageText,
        sceneClockStalled, sceneDayNumber, sceneFromHistory, sceneHeaderReminder,
        sceneNarration, sceneReplyText, statedSceneDate, takeSceneHeader
    };
})();
