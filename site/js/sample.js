// A made-up log for "Try a sample log" and the screenshots: the format
// ;log --xml --streams --timestamp="%T.%L" writes, with invented characters
// and text. It is a module, not a file the page fetches, so the content
// security policy can keep forbidding every network request.

export const SAMPLE_PATH = 'GSIV-Aldric/2026/12/2026-12-16_20-00-00.xml';

export const SAMPLE_LOG = String.raw`20:00:00.000
<mode id="GAME"/>
<!-- Above contents from reget; full logging now active -->
20:00:00.120: [log: XML Logging started, currently logging to C:/lich/logs/GSIV-Aldric/2026/12/2026-12-16_20-00-00.xml]
20:00:02.500: <!-- CLIENT -->look<!-- ENDCLIENT -->
20:00:02.610: <nav rm='7120'/><streamWindow id='room' title='Room' subtitle=" - Lantern Square, Fountain - 7120" location='center' target='drop' resident='true'/><clearStream id='room'/><pushStream id='room'/><compDef id='room desc'>Paper lanterns sway above the square.</compDef>
20:00:02.611: <compDef id='room exits'>Obvious paths: <d>north</d>, <d>east</d>, <d>south</d></compDef><popStream id='room'/>
20:00:02.612: <resource picture="0"/><style id="roomName" />[Lantern Square, Fountain] (u7120)
20:00:02.612: <style id=""/><style id="roomDesc"/>Paper lanterns strung between the rooftops sway in the evening breeze, throwing patches of amber light across the worn cobblestones.  A low fountain murmurs at the center of the square.  You also see a <a exist="-301" noun="fountain">marble fountain</a>, a <a exist="-302" noun="board">weathered notice board</a> and <pushBold/>a <a exist="7711" noun="rat">plague rat</a><popBold/>.<style id=""/>
20:00:02.613: Also here: <a exist="-401" noun="Brennet">Brennet</a>, <a exist="-402" noun="Corwyn">Corwyn</a>
20:00:02.613: Obvious paths: <a exist="-11" coord="1,2" noun="north">north</a>, <a exist="-11" coord="1,2" noun="east">east</a>, <a exist="-11" coord="1,2" noun="south">south</a>
20:00:02.614: <compass><dir value="n"/><dir value="e"/><dir value="s"/></compass><prompt time="1797400000">&gt;</prompt>
20:00:05.001: <pushStream id="speech"/><preset id='speech'><a exist="-401" noun="Brennet">Brennet</a> says</preset>, "Careful, that rat looks feverish."
20:00:05.002: <popStream/><preset id='speech'><a exist="-401" noun="Brennet">Brennet</a> says</preset>, "Careful, that rat looks feverish."
20:00:05.003: <prompt time="1797400005">&gt;</prompt>
20:00:07.200: <!-- CLIENT -->attack rat<!-- ENDCLIENT -->
20:00:07.350: You swing a <a exist="900" noun="falchion">steel falchion</a> at <pushBold/>a <a exist="7711" noun="rat">plague rat</a><popBold/>!
20:00:07.351:   AS: +142 vs DS: +38 with AvD: +36 + d100 roll: +71 = +211
20:00:07.352:    ... and hit for 58 points of damage!
20:00:07.352:    A clean strike to the neck.
20:00:07.353: The <pushBold/><a exist="7711" noun="rat">plague rat</a><popBold/> twitches and goes still.
20:00:07.354: <roundTime value='1797400010'/>Roundtime: 3 sec.
20:00:07.355: <prompt time="1797400007">R&gt;</prompt>
20:00:09.000: <pushStream id="thoughts"/>[Merchant] <a exist="-403" noun="Delphine">Delphine</a>: "Selling an enruned cloak, cheap!"
<popStream/><prompt time="1797400009">&gt;</prompt>
20:00:10.100: <!-- CLIENT -->search rat<!-- ENDCLIENT -->
20:00:10.200: <pushStream id='loot'/>You search the <pushBold/><a exist="7711" noun="rat">plague rat</a><popBold/>.
20:00:10.201: You find 42 silvers on the rat.
20:00:10.202: <popStream/><prompt time="1797400010">&gt;</prompt>
20:00:11.400: <!-- CLIENT -->;go2 bank<!-- ENDCLIENT -->
20:00:11.401: --- Lich: go2 active.
20:00:11.402: [go2: ETA: 0:00:02 (2 rooms to move through)]
20:00:11.500: [go2]>north
20:00:11.700: <resource picture="0"/><style id="roomName" />[Lantern Square, North End] (u7121)
20:00:11.701: <style id=""/><style id="roomDesc"/>The square narrows here between a cooper's shop and a tall stone counting house.<style id=""/>
20:00:11.702: Obvious paths: <a exist="-11" coord="1,2" noun="north">north</a>, <a exist="-11" coord="1,2" noun="south">south</a>
20:00:12.100: [go2]>go door
20:00:12.300: <resource picture="0"/><style id="roomName" />[Counting House, Lobby] (u7122)
20:00:12.301: <style id=""/><style id="roomDesc"/>Brass lamps light a long marble counter, behind which a <a exist="-501" noun="teller">bored teller</a> stacks coins.<style id=""/>
20:00:12.900: [go2: travel time: 0:00:01.500]
20:00:12.901: --- Lich: go2 has exited.
20:00:14.000: <preset id="whisper"><a exist="-402" noun="Corwyn">Corwyn</a> whispers</preset>, "Meet me by the counter."
20:00:15.000: <pushStream id="death"/> * Ewald was just struck down!
20:00:15.001: <popStream/>
20:00:16.000: <pushStream id="logons"/> * Fenna joins the adventure.
20:00:16.001: <popStream/>
20:00:18.500: <!-- CLIENT -->deposit all<!-- ENDCLIENT -->
20:00:18.600: You deposit 42 silvers into your account.  Your balance is now 15,482 silvers.
20:00:18.601: <prompt time="1797400018">&gt;</prompt>
20:01:00.000
`;
