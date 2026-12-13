# What is in Système D?

## The project

A project is everything you work on at one time, saved in one file. It has a name and a tempo in beats per minute (BPM), and it holds the lanes and one or more worksheets. Système D also keeps the project in the browser while you work, so nothing is lost when you close the window.

Everything you set up is saved with the project: the work itself, each worksheet's view, borders and selected ruler, and the settings of the tool bar (Loop, Segmentation, BPM lane and the placement). Only where you are in your editing is not saved: the mode, the highlight, the selections of lane and pattern modes, and the cursors, including the playhead, which only lasts while you are in transport mode.

## Worksheets

A worksheet is one page of the project. Each worksheet has its own sub-rulers, rectangles, segment lines, BPM lane, view and borders, and each is exported on its own. The lanes and the default tempo are shared by all worksheets, so you can try out variations of the same piece side by side. A worksheet has a name, which you can change in the Sheet field.

## The main ruler and its sub-rulers

The main ruler runs along the top of the worksheet and measures time in evenly spaced marks. From it you derive sub-rulers, and from those further sub-rulers. Each sub-ruler has a ratio m:n: its marks form m intervals in the space of n intervals of the ruler it is derived from. A 3:2 ruler puts three intervals where its parent has two, which is a triplet. A sub-ruler can also be shifted against its parent, and it gets its own colour.

Exactly one ruler is selected at a time, at first the main ruler; click a ruler, or use ruler mode, to select another. The selected ruler is the grid you draw on, resize rectangles with, move borders along and paste onto.

The rulers are the grid for what you place next. Changing a ruler's ratio or shift, or deleting it, moves nothing that was placed with it: rectangles, borders, segment lines and BPM lines stay where they are. Each edge of a rectangle keeps a copy of the ruler it was placed on, so recreating a ruler from a rectangle and pasting it exactly still work after its ruler has changed.

## Lanes

Lanes are the horizontal tracks below the rulers, one for each voice or instrument. Every lane has:

- a name;
- a key, which decides how its pitches are spelled in the score;
- a sound: a sine, triangle, square or sawtooth wave, a drum kit, or a singing voice;
- a volume from 0 to 100 percent.

A lane can be divided into segments by segment lines, for example to mark the phrases of a melody. Like everything you place, a segment line goes on a mark of the selected ruler. That ruler has to have a lighter background (a "binary" ruler, which divides the main ruler's intervals into halves, quarters, eighths, …), so that the segments can be written as bars in the score; with another ruler selected, or none, no line can be set, but existing lines can still be removed. The same holds for the lines of the BPM lane. Segment lines belong to the worksheet, so each worksheet can divide the same lane differently.

## The BPM lane

The BPM lane sits between the rulers and the other lanes; the "BPM lane" button shows and hides it. Its segment lines divide the time of the worksheet into segments, and each segment can have its own tempo. A segment without one plays at the project's tempo, the default. The tempos of the BPM lane apply to playback, to the MIDI export, where they become the tempo changes of the file, and to the score export. A tempo change holds for all lanes, so in the score each line of the BPM lane is also a bar line in every staff.

In the score, a staff's bar lines are its lane's segment lines. A lane without any takes the BPM lane's lines; with neither, each interval of the main ruler is a bar of 4/4. And since every line of the BPM lane is a bar line in all staves, it also divides the bars of lanes that have their own lines. After the last line, the last bar repeats until the music ends. With Segmentation on, every lane shows the BPM lane's lines and the repeated bars greyed out next to its own lines, with the length of each bar, so it shows the bars its staff will have. The bars of a lane never depend on the other lanes or on their order.

## Rectangles

A rectangle is one sound in a lane. Each of its two edges sits on a mark of a ruler of its own, so its start and length are always exact. A newly drawn rectangle has both edges on the selected ruler. When you resize it with another ruler, the moved edge goes onto that ruler, so a rectangle can start on a triplet and end on an eighth. A rectangle has:

- a pitch, or a drum in a drum lane;
- a chord: further notes above the pitch, played together with it;
- X-SAMPA: the sounds a voice lane sings, written in the X-SAMPA phonetic alphabet;
- a lyric: the words in their normal spelling, which go into the MIDI and LilyPond exports.

One rectangle at a time can be highlighted. The fields in the Rectangles row of the tool bar show and change the highlighted rectangle.

There is one clipboard: c in depeche mode copies the highlighted rectangle into it, and c or x in pattern mode the chosen rectangles, as a pattern. Whatever was copied last can be pasted in either mode, also in another worksheet; pattern mode can also integrate it, overwrite with it or trim with it. When you paste, the placement in the Rectangles row decides where the edges go. Press r in pattern mode to switch placements.

- **Exact**, the default: every edge stays on its own ruler. The paste cursor only stops where that is possible, so the pasted copy sounds exactly like the original.
- **Free**: the cursor moves along the selected ruler and lengths stay the same. An edge that lands off its ruler's marks moves to the coarsest ruler that has a mark there.
- **Quantized**: every edge moves to the nearest mark of the selected ruler. A rectangle whose edges meet on one mark is left out; the cursor shows it greyed out.
- **Scaled**: the pattern is stretched or squeezed so that its leftmost rectangle's ruler becomes the selected one. For example, three triplets pasted with an eighth ruler selected become three eighths.

## Borders and the playhead

Two green borders can mark an interval of the worksheet. Playback, looping and pattern mode work between the borders while they are visible. They are saved with the worksheet. The playhead shows where playback is.

## Undo

Every change to the work can be undone: to rectangles, rulers, lanes, segment lines, the BPM lane, worksheets and the BPM. There is one history for the whole project. Press z, or Ctrl+Z outside a text field, in any mode to undo the last change, and y, or Ctrl+Y, to redo it. If the change was made in another worksheet, that worksheet is shown. Undo also puts the highlight back where it was, and the green line of next mode or a paste cursor, if one is shown. One step is what one key, one click or drag, or one visit to a text field changed. Selecting rulers or lanes, choosing rectangles in pattern mode, moving cursors or borders, scrolling and zooming, and the settings of the tool bar (Loop, Segmentation, BPM lane, placement) are not steps, even though the selected ruler, the borders, the view and the settings are saved. The history starts afresh when a project is opened or started over, and is not saved.

## Modes

Modes decide what the keys do. You switch modes by typing "m" and then the mode's key, for example "m h" for the overview of all keys. The current mode is always shown in the Mode field of the tool bar.

The help window in the lower right corner explains whatever the mouse pointer is over. When something can't be done, for example deleting the last worksheet, pasting where the space is taken, or setting a segment line while a ruler without a lighter background is selected, it shows why, in inverted colours. The warning stays until the pointer moves onto something else that has an explanation.
