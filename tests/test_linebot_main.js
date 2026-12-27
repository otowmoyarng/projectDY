'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const MAIN_JS_PATH = path.resolve(__dirname, '..', 'back-app', 'gas', 'LineBot', 'src', 'Main.js');
const mainSource = fs.readFileSync(MAIN_JS_PATH, 'utf8');

/**
 * Format a local date as yyyy/MM/dd, the format used in the "運行予定日" sheet.
 * Noon is used as the base time so that adding days never crosses a DST boundary.
 */
function dateString(offsetDays = 0) {
    const date = new Date();
    date.setHours(12, 0, 0, 0);
    date.setDate(date.getDate() + offsetDays);
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    return `${year}/${month}/${day}`;
}

function currentYearMonth() {
    const date = new Date();
    return `${date.getFullYear()}/${String(date.getMonth() + 1).padStart(2, '0')}`;
}

/**
 * Load Main.js into an isolated GAS-like context with stubbed Google Apps Script globals.
 */
function loadMain(table) {
    const broadcasts = [];
    const requestedMonths = [];
    const context = {
        sheetAccessor: {
            GetCalender(yearMonth) {
                requestedMonths.push(yearMonth);
                return table;
            },
        },
        DateUtil: {
            GetCurrentYm() {
                return currentYearMonth();
            },
        },
        LineApiDriver: {
            BroadcastMessage(message) {
                broadcasts.push(message);
            },
        },
        console,
    };
    vm.createContext(context);
    vm.runInContext(mainSource, context, { filename: MAIN_JS_PATH });
    return { context, broadcasts, requestedMonths };
}

test('Main broadcasts both the up and down runs when both are scheduled today', () => {
    const table = [
        [dateString(-1), 'こだま', '下り'],
        [dateString(0), 'のぞみ', '上り'],
        [dateString(1), 'のぞみ', '下り'],
        [dateString(0), 'のぞみ', '下り'],
    ];
    const { context, broadcasts, requestedMonths } = loadMain(table);

    context.Main();

    assert.deepEqual(requestedMonths, [currentYearMonth()]);
    assert.deepEqual(broadcasts, [
        '今日はのぞみ上りの検測予定日です。',
        '今日はのぞみ下りの検測予定日です。',
    ]);
});

test('Main broadcasts every run scheduled today in sheet order', () => {
    const table = [
        [dateString(0), 'のぞみ', '上り'],
        [dateString(0), 'こだま', '下り'],
        [dateString(0), 'こだま', '上り'],
    ];
    const { context, broadcasts } = loadMain(table);

    context.Main();

    assert.deepEqual(broadcasts, [
        '今日はのぞみ上りの検測予定日です。',
        '今日はこだま下りの検測予定日です。',
        '今日はこだま上りの検測予定日です。',
    ]);
});

test('Main broadcasts once when only one run is scheduled today', () => {
    const table = [
        [dateString(-1), 'のぞみ', '上り'],
        [dateString(0), 'こだま', '下り'],
        [dateString(1), 'こだま', '上り'],
    ];
    const { context, broadcasts } = loadMain(table);

    context.Main();

    assert.deepEqual(broadcasts, ['今日はこだま下りの検測予定日です。']);
});

test('Main broadcasts nothing when no run is scheduled today', () => {
    const table = [
        [dateString(-1), 'のぞみ', '上り'],
        [dateString(1), 'のぞみ', '下り'],
        ['', 'のぞみ', '上り'],
    ];
    const { context, broadcasts } = loadMain(table);

    context.Main();

    assert.deepEqual(broadcasts, []);
});

test('IsToday returns false for an invalid date', () => {
    const { context } = loadMain([]);

    assert.equal(context.IsToday(''), false);
    assert.equal(context.IsToday('2021/09/32'), false);
});
