import * as React from 'react';
import {useCurrentFrame} from 'remotion';
import {FONT_MONO, FONT_SANS, FONT_SERIF} from '../lib/shotcraft';

const ink = '#140f14';
const gold = '#f5cf83';
const cream = '#fff0ce';
const repo = 'https://github.com/Merziller/dsh-video-workbench';
const closing = 'GitHub 开源仓库 Merziller 斜杠 dsh-video-workbench，点亮 Star 立即免费上手！';
const seq = (n: number): number[] => Array.from({length:n}, (_: unknown, i: number): number => i);
const ease = (a: number, b: number, t: number): number => {const p = Math.min(1, Math.max(0, (t-a)/(b-a))); return p*p*(3-2*p);};
const useShot = (scene: any): number => {const f = useCurrentFrame(); return Math.min(1, Math.max(0, f / Math.max(1, (Number(scene?.durationInFrames) || 61)-1)));};
const sheet: React.CSSProperties = {display:'block',width:'100%',height:'100%',background:ink};

// Profile carved in two plates: the cheek and the projecting helmet brim remain readable in silhouette.
const Helm: React.FC = () => <g><path d='M-25 -12 Q-28 -38 -8 -42 L-14 -55 L4 -52 Q25 -44 28 -21 L39 -15 L23 -11 L24 -3 L30 3 L23 6 L21 18 L8 20 L4 32 L-18 28 L-18 7 L-30 14Z' fill={ink}/><path d='M-26 -17 Q0 -26 33 -16 M-18 -30 Q-8 -39 5 -38' fill='none' stroke='#bb895e' strokeWidth='2.8'/></g>;

const Dust: React.FC<{t:number; n:number; y:number; h:number}> = ({t,n,y,h}) => <g fill={gold}>{seq(n).map((i:number) => {const p=(i*.618034+t*.2)%1; return <ellipse key={i} cx={(i*127.7+t*(20+i%7))%1080} cy={y+(1-p)*h} rx={1+i%3} ry={1+i%2} opacity={.35*Math.sin(Math.PI*p)}/>;})}</g>;

const RepoLine: React.FC = () => <g><path d='M25 899 H1055 V985 H25Z' fill='#191214'/><path d='M25 899 H1055 M25 985 H1055' fill='none' stroke='#997747' strokeWidth='2'/><path d='M25 899 l10 7 -10 7 M1055 971 l-10 7 10 7' fill={gold}/><text x='540' y='953' textAnchor='middle' fontFamily={FONT_MONO} fontWeight='700' fontSize='34' textLength='972' lengthAdjust='spacingAndGlyphs' fill='#ffe299'>{repo}</text></g>;

const Scene_scene_21: React.FC<CustomSceneProps> = ({scene,idx}) => {
  const t=useShot(scene), step=t*12, x=202+318*ease(0,.83,t), bob=3*Math.sin(step*2), sway=8*Math.sin(step);
  const lx=x+111+sway, ly=993+bob, tx=797-257*ease(.29,.73,t), safe=tx+119<=705;
  return <svg viewBox='0 0 1080 1920' style={sheet} aria-label='避挡：持灯人检查字幕安全区'>
    <defs><linearGradient id={`dusk${idx}`} x2='0' y2='1'><stop stopColor='#392332'/><stop offset='.55' stopColor='#bd573a'/><stop offset='1' stopColor='#322029'/></linearGradient><radialGradient id={`lamp${idx}`}><stop stopColor='#fff1bd' stopOpacity='.9'/><stop offset='.3' stopColor='#ffb246' stopOpacity='.42'/><stop offset='1' stopColor='#ffc573' stopOpacity='0'/></radialGradient></defs>
    <rect width='1080' height='1440' fill={`url(#dusk${idx})`}/><circle cx='598' cy='602' r='208' fill='#edaf67'/><path d='M0 759 L209 648 302 679 470 600 629 718 825 638 1080 720 V1120 H0Z' fill='#79505b'/><path d='M0 850 L256 754 391 802 575 735 763 817 963 730 1080 777 V1180 H0Z' fill='#513542'/>
    <path fill='#241822' fillRule='evenodd' d='M0 270 H1080 V1295 H0Z M176 1218 H904 V581 Q861 374 540 320 Q219 374 176 581Z'/><path d='M0 265 Q232 268 340 218 L540 148 L740 218 Q872 263 1080 265 L1022 297 H58Z' fill={ink}/><path d='M42 270 Q264 263 358 222 L540 164 L722 222 Q833 263 1038 270' fill='none' stroke='#a7734e' strokeWidth='5'/>
    <text x='55' y='117' fill={gold} fontFamily={FONT_SANS} fontSize='31' letterSpacing='4'>抖音发布预检</text><path d='M176 585 V1218 H904 V585' fill='none' stroke='#c99869' strokeWidth='4'/>
    <g fill='#8d2029' opacity={.55+.25*ease(0,.3,t)}><rect x='706' y='568' width='194' height='646'/><rect x='180' y='1124' width='526' height='90'/></g><path d='M705 563 V1124 H180' stroke='#f7b593' strokeWidth='4' strokeDasharray='10 10' fill='none'/><text x='804' y='623' textAnchor='middle' fill='#ffe1c0' fontFamily={FONT_SANS} fontSize='30'>遮挡区</text>
    <circle cx={lx} cy={ly} r='196' fill={`url(#lamp${idx})`}/><path d={`M${lx} ${ly} L${tx-146} 695 Q${tx} 631 ${tx+149} 695Z`} fill='#ffcf7a' opacity='.12'/>
    <g transform={`translate(${x} ${1045+bob})`}><g stroke={ink} strokeWidth='22' strokeLinecap='round' fill='none'><path d={`M-11 29 l${-16*Math.sin(step)} 42 l${-24*Math.sin(step)} 42 h18`}/><path d={`M8 28 l${19*Math.sin(step)} 42 l${23*Math.sin(step)} 42 h18`}/></g><path d={`M-20 -100 Q-31 -57 ${-51+sway} 46 Q-8 59 36 39 L26 -63 L13 -96Z`} fill={ink}/><g transform='translate(0 -120)'><Helm/></g><path d={`M17 -86 Q41 -61 52 -81 L${105+sway} -100`} fill='none' stroke={ink} strokeWidth='20' strokeLinecap='round'/><path d={`M${105+sway} -99 l6 32`} stroke={ink} strokeWidth='4'/><g transform={`translate(${111+sway} -52)`}><path d='M-18 -14 Q-24 0 -15 19 H15 Q24 0 18 -14Z' fill='#ffce72' stroke='#70371f' strokeWidth='4'/><path d='M-18 -16 H18 M-15 20 H15 M0 20 v15' stroke={ink} strokeWidth='5'/></g></g>
    <text x={tx} y='760' textAnchor='middle' fontFamily={FONT_SERIF} fontWeight='800' fontSize='57' fill={safe?cream:'#ff977f'} stroke='#542829' strokeWidth='2' paintOrder='stroke'>字幕示例</text><path d='M0 1218 H1080 V1920 H0Z' fill={ink}/><text x='540' y='1358' textAnchor='middle' fontFamily={FONT_SERIF} fontSize='54' fill={cream}>{safe?'字幕已移入安全区':'检查字幕边界'}</text><Dust t={t} n={22} y={380} h={690}/>
  </svg>;
};

const Casket: React.FC<{lid:number; mark:number}> = ({lid,mark}) => <g><path d='M-244 0 L-204 -32 H244 L203 0Z' fill='#28181b' stroke='#c59a62' strokeWidth='4'/><path d='M-244 0 H203 V103 H-244Z' fill='#67352c' stroke='#b98b55' strokeWidth='4'/><path d='M203 0 L244 -32 V70 L203 103Z' fill='#382323' stroke='#aa784e' strokeWidth='3'/>{[-218,165].map((v:number) => <path key={v} d={`M${v} 0 h19 v103 h-19Z`} fill='#bd8c51'/>)}<path d='M-197 12 H161 M-197 89 H161' stroke='#d5a868' strokeWidth='2'/><g transform={`translate(0 ${-lid*188})`}><path d='M-249 -10 L-207 -44 H250 L208 -10Z' fill='#aa6743' stroke='#d5ae76' strokeWidth='4'/><path d='M-249 -10 H208 V5 H-249Z' fill='#583129'/><path d='M208 -10 l42 -34 v16 L208 5Z' fill='#805138'/></g><text x='-20' y='66' textAnchor='middle' fontFamily={FONT_SERIF} fontSize='40' fontWeight='700' fill={gold} opacity={mark}>Publish Pack</text></g>;

const Scene_scene_22: React.FC<CustomSceneProps> = ({scene,idx}) => {
  const t=useShot(scene), load=ease(.04,.45,t), shut=ease(.46,.7,t), offer=ease(.7,1,t), cx=497+136*offer, cy=986-21*offer, scale=1.12-.14*offer;
  return <svg viewBox='0 0 1080 1920' style={sheet} aria-label='交片：成片卷轴装入发布匣'>
    <defs><linearGradient id={`hall${idx}`} x1='0' y1='0' x2='1' y2='1'><stop stopColor='#30232b'/><stop offset='.53' stopColor='#89503d'/><stop offset='1' stopColor='#291c25'/></linearGradient></defs><rect width='1080' height='1450' fill={`url(#hall${idx})`}/><path d='M741 190 L1080 98 V1220 L608 1320Z' fill='#ce9568'/><path d='M741 190 L1080 98 V148 L769 233 L655 1309 L608 1320Z' fill='#493039'/><path d='M0 1290 L1080 1160 V1920 H0Z' fill={ink}/><path d='M0 1340 L1080 1210 M0 1380 L1080 1250' stroke='#493038' strokeWidth='7'/>
    <text x='68' y='175' fill={gold} fontFamily={FONT_SANS} fontSize='31' letterSpacing='5'>成片导出</text><text x='57' y='335' fontFamily={FONT_SERIF} fontSize='148' fontWeight='800' fill={cream}>交片</text>
    <g transform={`translate(154 ${711+3*Math.sin(t*5)}) scale(2.35)`}><Helm/><path d='M-20 25 Q-67 36 -89 87 L-138 233 Q-53 208 -17 240 L64 217 L48 82 L16 27Z' fill={ink}/><path d='M-49 48 Q-3 77 25 58 M-54 62 Q-9 91 29 72 M-30 95 L-65 196' fill='none' stroke='#6c4840' strokeWidth='3'/></g>
    <path d={`M212 818 Q274 842 315 963 L${cx-131} ${cy+91}`} fill='none' stroke={ink} strokeWidth='66' strokeLinecap='round'/><g transform={`translate(${cx} ${cy}) scale(${scale})`}><g transform={`translate(-16 ${-124+138*load}) rotate(${-8+8*load})`} opacity={1-ease(.34,.47,t)}><rect x='-147' y='-37' width='294' height='69' rx='28' fill='#e9c78c'/><ellipse cx='143' cy='-3' rx='17' ry='33' fill='#ae7544' stroke='#f8deaa' strokeWidth='5'/><path d='M-98 -37 V32 M-86 -37 V32' stroke='#a14035' strokeWidth='8'/><text x='21' y='9' textAnchor='middle' fontSize='29' fontFamily={FONT_MONO} fontWeight='700' fill='#482b24'>1080P MP4</text></g><Casket lid={1-shut} mark={ease(.62,.77,t)}/></g>
    <path d={`M${cx-164} ${cy+91} q39 9 72 -1 l46 -13 q10 -3 10 4 l-31 22 q-41 17 -95 12Z`} fill={ink}/><text x='71' y='1373' fontFamily={FONT_MONO} fontSize='39' fill={gold}>1080P MP4</text><Dust t={t} n={20} y={310} h={550}/>
  </svg>;
};

const Door: React.FC<{dir:number; open:number}> = ({dir,open}) => <g transform={`translate(${540+dir*open*422} 0) scale(${dir} 1)`}><path d='M0 337 H506 V1145 H0Z' fill='#59312f' stroke='#2b1d24' strokeWidth='9'/>{seq(6).map((i:number) => <g key={i}><path d={`M${8+i*84} 345 v785`} stroke='#40262c' strokeWidth='5'/>{[427,569,746,1040].map((y:number) => <g key={y}><circle cx={39+i*84} cy={y} r='10' fill='#311f24'/><circle cx={37+i*84} cy={y-3} r='6' fill='#b38656'/></g>)}</g>)}<path d='M10 837 H490 V866 H10Z' fill='#34242a'/><circle cx='68' cy='685' r='25' stroke='#bc935f' strokeWidth='8' fill='none'/></g>;

const Scene_scene_23: React.FC<CustomSceneProps> = ({scene,idx}) => {
  const t=useShot(scene), latch=ease(0,.29,t), open=ease(.27,.92,t), gx=530-173*latch-168*open;
  return <svg viewBox='0 0 1080 1920' style={sheet} aria-label='开城：MIT 开源许可与完整仓库地址'>
    <defs><linearGradient id={`bronze${idx}`} x2='1' y2='.7'><stop stopColor='#654a37'/><stop offset='.35' stopColor='#d0aa70'/><stop offset='.58' stopColor='#edc993'/><stop offset='1' stopColor='#92704f'/></linearGradient></defs><rect width='1080' height='1420' fill='#352832'/><circle cx='541' cy='614' r='289' fill='#cf8f61'/><path d='M0 883 L254 732 353 777 612 656 794 751 933 703 1080 769 V1210 H0Z' fill='#77535a'/>
    <path d='M333 306 V445 M747 306 V445' stroke='#583d33' strokeWidth='12'/><path d='M305 435 H775 L801 461 V695 L776 720 H304 L279 695 V461Z' fill={`url(#bronze${idx})`} stroke='#3b2c2a' strokeWidth='8'/><path d='M310 453 H770 L782 466 V686 L766 702 H312 L298 688 V468Z' stroke='#624938' fill='none' strokeWidth='3'/><text x='540' y='599' textAnchor='middle' fontFamily={FONT_SERIF} fontWeight='800' fontSize='136' fill='#302222'>MIT</text><text x='540' y='660' textAnchor='middle' fontFamily={FONT_MONO} fontSize='34' letterSpacing='6' fill='#463128'>LICENSE</text>
    <Door dir={-1} open={open}/><Door dir={1} open={open}/><path d='M0 313 Q166 305 298 241 L540 190 L782 241 Q914 305 1080 313 L1058 346 H22Z' fill={ink}/><path d='M12 311 Q170 299 308 239 L540 199 L772 239 Q910 299 1068 311' stroke='#ae865e' strokeWidth='4' fill='none'/><path d='M0 1138 H1080 V1920 H0Z' fill={ink}/><path d='M0 1189 H1080 M0 1224 H1080' stroke='#4e373a' strokeWidth='8'/>
    <g transform={`translate(${gx} 838)`}><g transform={`rotate(${-4-8*latch})`}><g transform='translate(-52 -89) scale(.9)'><Helm/></g><path d='M-71 -70 Q-109 -34 -120 93 L-147 236 L-60 248 L-24 92 L7 38 L-30 -56Z' fill={ink}/><path d='M-42 -49 l47 32 54 -17' fill='none' stroke={ink} strokeWidth='25' strokeLinecap='round'/></g><path d={`M-147 ${-22-28*latch} h303 v22 h-303Z`} fill='#a4784b' stroke='#392829' strokeWidth='4'/><path d={`M39 ${-19-28*latch} q8 -9 17 -2 l-1 19 h-15Z`} fill={ink}/></g>
    <text x='57' y='147' fontFamily={FONT_SERIF} fontSize='68' fill={cream} fontWeight='700'>开城</text><RepoLine/><text x='540' y='1355' textAnchor='middle' fontFamily={FONT_SERIF} fontSize='58' fill={cream}>源码开放 · 免费商用</text><Dust t={t} n={17} y={356} h={440}/>
  </svg>;
};

const Bearer: React.FC<{side:number; release:number}> = ({side,release}) => <g transform={`translate(${side===1?183:897} 543) scale(${side} 1)`}><g transform={`translate(0 ${2*release}) rotate(${3-3*release}) scale(1.42)`}><Helm/></g><path d='M-32 36 Q-88 52 -99 119 L-162 356 Q-85 329 -47 360 L30 327 L39 127 L24 42Z' fill={ink}/><path d='M-67 61 Q-14 98 25 65 M-69 74 Q-12 112 29 78' stroke='#936a50' fill='none' strokeWidth='4'/><g transform={`rotate(${release*10} 18 90)`}><path d='M8 66 Q62 82 103 148 L169 152 L174 195 L76 203 L-13 126Z' fill={ink}/><path d='M142 152 l-4 44 M151 154 l-3 40' stroke='#b18556' strokeWidth='5'/><path d={`M165 159 l26 1 34 -9 q11 -3 9 4 l-16 13 27 -5 q8 0 4 6 l-29 16 -46 6Z`} fill={ink}/></g></g>;

const Scene_scene_24: React.FC<CustomSceneProps> = ({scene,idx}) => {
  const t=useShot(scene), release=ease(.02,.44,t), glow=ease(.16,.52,t), breath=.92+.08*Math.sin(t*7);
  const line=String(scene?.stageSpec?.closingLine || closing), comma=line.indexOf('，'), first=comma<0?line:line.slice(0,comma+1), last=comma<0?'':line.slice(comma+1);
  return <svg viewBox='0 0 1080 1920' style={sheet} aria-label={line}>
    <defs><linearGradient id={`ash${idx}`} x2='0' y2='1'><stop stopColor='#251e2c'/><stop offset='.54' stopColor='#936157'/><stop offset='1' stopColor='#412d37'/></linearGradient><radialGradient id={`star${idx}`}><stop stopColor='#fff6bf' stopOpacity='.9'/><stop offset='.28' stopColor='#ffce69' stopOpacity='.57'/><stop offset='1' stopColor='#ffbf57' stopOpacity='0'/></radialGradient></defs><rect width='1080' height='1430' fill={`url(#ash${idx})`}/><circle cx='540' cy='564' r='224' fill='#dcab7c'/><path d='M0 578 L219 521 394 587 532 557 773 603 978 525 1080 558 V853 H0Z' fill='#775763'/><path d='M0 721 L177 661 308 696 476 653 685 724 899 664 1080 710 V910 H0Z' fill='#4b3744'/><path d='M64 402 Q221 384 316 395 L419 407 L165 413Z M689 473 Q805 451 994 467 L1048 477Z' fill='#deaa8c' opacity='.55'/>
    <text x='540' y='222' textAnchor='middle' fill={cream} fontFamily={FONT_SERIF} fontWeight='800' fontSize='91' letterSpacing='8'>点星</text><Bearer side={1} release={release}/><Bearer side={-1} release={release}/><path d='M359 784 H715 L767 899 H309Z' fill='#35282d'/><path d='M373 795 H700 M349 846 H728' stroke='#84654f' strokeWidth='4'/><g transform='translate(554 689) scale(.88)'><Casket lid={0} mark={0}/></g>
    <g transform='translate(539 731)'><circle r={105*breath} fill={`url(#star${idx})`} opacity={glow}/><path d='M0 -38 L10 -12 L38 -11 L16 7 L22 36 L0 20 L-23 36 L-16 7 L-38 -11 L-10 -12Z' fill={glow>.45?'#ffe6a1':'#b58e57'} stroke={gold} strokeWidth='3'/><g opacity={glow*breath} stroke='#ffeac1' strokeWidth='2'>{seq(8).map((i:number) => <path key={i} transform={`rotate(${i*45})`} d={`M0 -48 v${-9-glow*(i%2?7:17)}`}/>)}</g></g>
    <rect x='0' y='985' width='1080' height='935' fill={ink}/><RepoLine/><text textAnchor='middle' fontFamily={FONT_SANS} fontWeight='650' fill={cream} aria-label={line}><tspan x='540' y='1124' fontSize='32'>{first}</tspan><tspan x='540' y='1223' fontFamily={FONT_SERIF} fontSize='62' fill={gold}>{last}</tspan></text><path d='M389 1314 H521 M559 1314 H691' stroke='#8f704d' strokeWidth='2'/><path d='M540 1306 l8 8 -8 8 -8 -8Z' fill={gold}/>
  </svg>;
};

export interface CustomSceneProps { scene: any; idx: number; total: number; beats: any[]; }
export const BATCH_06_SCENES: Record<string, React.FC<CustomSceneProps>> = {
  'scene-21': Scene_scene_21,
  'scene-22': Scene_scene_22,
  'scene-23': Scene_scene_23,
  'scene-24': Scene_scene_24
};