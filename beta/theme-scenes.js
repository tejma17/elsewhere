const ground = Object.freeze({
  winter: `
    <path class="far" fill="var(--scene-back)" d="M0 79 30 67 60 73 99 44 133 67 165 37 211 74 252 62 287 77 329 55 366 75 390 70v40H0Z"/>
    <path class="snow" fill="var(--page)" opacity=".7" d="m99 44-17 22 17-7 10 5 9-8Zm66-7-18 24 18-8 13 10 10-6Z"/>
    <path class="mid" fill="var(--scene-mid)" d="M0 85q44-13 92-3t97-1q53-13 101-1t100-2v32H0Z"/>
    <path class="trees" fill="var(--scene-tree)" d="m43 53-8 16h4l-9 15h10v9h6v-9h10l-9-15h4Zm28 7-7 14h4l-8 13h8v7h5v-7h9l-8-13h4Zm46 3-6 12h3l-7 12h8v6h4v-6h8l-7-12h3Zm215-14-9 18h5l-10 17h11v10h6V84h12l-10-17h4Zm26 14-6 12h3l-7 13h8v7h4v-7h8l-7-13h3Z"/>
    <path class="near" fill="var(--scene-front)" d="M0 94q45-12 95-1t104-1q43-11 91-2t100-1v21H0Z"/>
    <path class="snow" fill="var(--page)" d="M0 98q45-11 96-2t102-1q48-10 96-1t96-1v17H0Z"/>
    <path class="mid" fill="var(--scene-mid)" d="M241 99q16-8 48-7t57 8q14 5-8 8H237q-17-4 4-9Z"/>
    <path class="snow" fill="var(--page)" opacity=".83" d="m252 97 32-2 19 4-13 6-39-1-12-3Zm60 5 18-2 11 3-13 3-20-1Z"/>
    <path class="near" fill="var(--scene-front)" opacity=".45" d="m304 97 15 1-8 1-11-1Zm-67 8 12 1-6 1-9-1Z"/>`,
  alpine: `
    <path class="far" fill="var(--scene-back)" d="M0 87 39 55 62 65 114 20 166 76 201 46 247 81 299 32 353 75 390 55v55H0Z"/>
    <path class="snow" fill="var(--page)" opacity=".68" d="m114 20-24 28 18-6 10 9 9-7 17 9Zm185 12-20 24 18-7 11 9 10-4Z"/>
    <path class="mid" fill="var(--scene-mid)" d="M0 87q50-17 98-2t98 0q51-16 100 1t94-3v27H0Z"/>
    <path class="near" fill="var(--scene-front)" d="M0 97q54-13 108-1t105-1q50-13 91-4t86 2v17H0Z"/>
    <path class="snow" fill="var(--page)" opacity=".5" d="M220 84q-20 9-17 15t-34 11h27q29-9 20-14t16-12Z"/>
    <path class="trees" fill="var(--scene-tree)" d="m42 62-7 15h4l-9 14h10v10h5V91h10l-9-14h4Zm24 9-6 12h3l-7 12h8v7h4v-7h8l-7-12h3Zm273-9-8 16h4l-9 15h10v10h6V93h10l-9-15h4Zm24 12-5 11h3l-7 11h7v7h5v-7h7l-7-11h3Z"/>
    <path class="trees" fill="var(--scene-tree)" opacity=".5" d="m108 102 2-5 2 5 4-2-2 5h-8Zm192 1 2-5 3 5 3-2-1 4h-10Z"/>`,
  tropical: `
    <path class="far" fill="var(--scene-back)" d="M0 77q48-8 91-1t100-1q54-7 106 1t93-2v36H0Z"/>
    <path class="mid" fill="var(--scene-mid)" d="M0 89q47-8 97-1t104-1q51-8 100-1t89 0v24H0Z"/>
    <path class="snow" fill="var(--page)" opacity=".7" d="M138 87q46 5 96 1t90 1q-40 0-88 3t-98-5Zm69 12q47 3 85 0t67 1q-38 2-67 3t-85-4Z"/>
    <path class="near" fill="var(--scene-front)" d="M0 69q65-3 108 22t127 19H0Z"/>
    <path class="snow" fill="var(--page)" d="M0 79q61-4 105 18t130 13h-66q-41-1-79-13T0 86Z"/>
    <path class="trees" fill="var(--scene-tree)" d="M59 91q8-22 8-42l5-1q2 23-6 46Zm10-44Q47 28 32 44q20-5 35 8Zm0 2Q49 45 43 61q17-10 26-8Zm0-2q-7-25 10-30-6 17-6 31Zm2 0q18-22 35-10-20 0-32 14Zm2 3q24-2 26 15-14-12-27-11Z"/>
    <path class="trees" fill="var(--scene-tree)" opacity=".75" d="M25 90q5-11 3-22h4q3 12-1 24Zm5-23Q14 57 6 67q14-2 24 4Zm1 0q3-17 15-15-8 8-12 18Zm2 2q16-10 23 2-14-4-23 2Z"/>
    <path class="near" fill="var(--scene-front)" d="M0 99q34-8 68 3t64 8H0Z"/>`,
  heritage: `
    <path class="far" fill="var(--scene-back)" d="M0 75h34V65h24v10h38V58h20v17h45V67h30v43H0Zm207-4h24V58h24v13h66V62h22v9h47v39H207Z"/>
    <path class="mid" fill="var(--scene-mid)" fill-rule="evenodd" d="M224 38h98v67h-98Zm25 67h48V77a24 24 0 0 0-48 0Z"/>
    <path class="far" fill="var(--scene-back)" d="M219 34h108v8H219Zm11 11h86v5h-86Z"/>
    <path class="near" fill="var(--scene-front)" d="M0 96q73-7 148-3t142 2q56-4 100 0v15H0Z"/>
    <path class="snow" fill="var(--page)" opacity=".55" d="m251 103 44-1 29 8H227Zm-78-1 36 1 7 3-42-1Z"/>
    <path class="trees" fill="var(--scene-tree)" d="M64 94V72h4v22Zm2-24c-15 3-20-5-14-12-3-10 12-18 20-10 12-2 18 11 10 17-1 8-10 10-16 5Zm43 29V82h4v17Zm2-18c-12 1-16-6-11-12-2-8 11-13 16-7 10 0 13 10 7 14-1 6-7 8-12 5Z"/>
    <path class="mid" fill="var(--scene-mid)" d="M46 93h40l-4 13H50Zm49 4h33l-4 11H99Z"/>
    <path class="trees" fill="var(--scene-tree)" d="m349 98-5-8 8 4 4-12 3 12 8-5-4 9Z"/>
    <path class="mid" fill="var(--scene-mid)" d="M344 97h23l-3 11h-17Z"/>`,
});

const day = Object.freeze({
  winter: '<path class="far" fill="var(--scene-back)" d="m0 30 13-13 9 8L35 8l19 24h6v8H0Z"/><path class="snow" fill="var(--page)" d="m35 8-8 11 8-3 5 5 3-3Z"/><path class="near" fill="var(--scene-front)" d="M0 32q15-5 30 0t30-1v9H0Z"/><path class="trees" fill="var(--scene-tree)" d="m13 18-5 9h3l-6 8h7v5h3v-5h6l-6-8h3Z"/><path class="snow" fill="var(--page)" d="M0 36q15-5 30-1t30-1v6H0Z"/>',
  alpine: '<path class="far" fill="var(--scene-back)" d="m0 30 15-14 9 10L39 5l21 26v9H0Z"/><path class="snow" fill="var(--page)" opacity=".75" d="m39 5-10 14 8-3 4 5 5-5Z"/><path class="mid" fill="var(--scene-mid)" d="M0 31q15-8 31-1t29-1v11H0Z"/><path class="near" fill="var(--scene-front)" d="M0 36q20-6 35-1t25-1v6H0Z"/><path class="trees" fill="var(--scene-tree)" d="m12 23-4 8h2l-4 6h5v3h3v-3h5l-4-6h2Z"/>',
  tropical: '<path class="far" fill="var(--scene-back)" d="M0 25q15-3 30 0t30-1v16H0Z"/><path class="mid" fill="var(--scene-mid)" d="M0 31q14-3 30 0t30-1v10H0Z"/><path class="near" fill="var(--scene-front)" d="M0 29q18-1 30 6t30 5H0Z"/><path class="snow" fill="var(--page)" d="M0 32q16-1 29 5t31 3H30q-12-5-30-5Z"/><path class="trees" fill="var(--scene-tree)" d="M17 34q4-11 4-21h3q0 12-4 23Zm6-22Q11 3 6 12q10-3 16 3Zm0 0q2-12 10-10-5 6-7 12Zm2 1q12-7 18 2-10-3-18 1Z"/>',
  heritage: '<path class="far" fill="var(--scene-back)" d="M0 23h11v-5h9v5h40v17H0Z"/><path class="mid" fill="var(--scene-mid)" fill-rule="evenodd" d="M28 10h25v28H28Zm6 28h13V24a6.5 6.5 0 0 0-13 0Z"/><path class="far" fill="var(--scene-back)" d="M26 8h29v4H26Z"/><path class="near" fill="var(--scene-front)" d="M0 34q15-3 30 0t30-1v7H0Z"/><path class="trees" fill="var(--scene-tree)" d="M12 34V23h3v11Zm1-12c-9 1-10-7-5-9 0-6 10-7 11-1 6 1 6 8 1 9-2 3-5 3-7 1Z"/><path class="mid" fill="var(--scene-mid)" d="M7 33h14l-2 7H9Z"/>',
});

const select = (collection, theme) => Object.hasOwn(collection, theme) ? collection[theme] : collection.winter;

export function groundScene(theme = 'winter') {
  return `<svg viewBox="0 0 390 140" preserveAspectRatio="xMidYMax slice" aria-hidden="true" focusable="false" xmlns="http://www.w3.org/2000/svg">${select(ground, theme)}<path fill="${theme==='winter'?'var(--page)':'var(--scene-front)'}" d="M0 104q72-5 143 0t142 0q53-4 105 0v36H0Z"/></svg>`;
}

export function dayScene(theme = 'winter') {
  return `<svg class="day-art" viewBox="0 0 60 40" preserveAspectRatio="xMidYMax meet" aria-hidden="true" focusable="false" xmlns="http://www.w3.org/2000/svg">${select(day, theme)}</svg>`;
}
