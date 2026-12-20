/* =========================================================================
   password.js — makes the backup password: 6 random common words,
   e.g. "maple-river-cloud-seven-anchor-tulip". Easy to type into the
   script on a computer, hard to guess (314 words → 314^6 ≈ 9.6 × 10^14
   combinations).
   ========================================================================= */

const WORDS = (
  'acorn actor adult agent alarm album alert alley amber angle ankle apple apron arena armor arrow ' +
  'aspen atlas attic audio award bacon badge bagel baker bamboo banjo barn basil basin beach beacon ' +
  'beard bench berry bison blade blank blaze bloom board bonus boost booth brain brave bread brick ' +
  'bridge brook brush bucket buddy cabin cable cactus camel candy canoe canvas cargo carpet castle cedar ' +
  'chair chalk charm chess chief cider cinema circle civic claim clerk cliff clock cloud coach coast ' +
  'cobalt cocoa comet coral cotton couch cover craft crane crisp crown cubic curve daisy dance delta ' +
  'denim depot desert diary dinner disco dolphin donut dozen dragon drama dream drift drum eagle earth ' +
  'easel echo elbow ember empire engine epoch equal fable fabric falcon fancy farm feast fern ferry ' +
  'fiber field fig film flame flute focus forest fossil fox frame fresh frost fruit galaxy garden garlic ' +
  'gecko giant ginger glass globe glove grain grape gravel guitar habit hammer harbor harvest hazel ' +
  'heron hiking honey horizon hotel humble igloo index indigo island ivory jacket jaguar jelly jewel ' +
  'jolly juice jungle kayak kernel kettle kiwi koala ladder lagoon lake lantern laptop lemon lilac lily ' +
  'linen lizard lobby locket lotus lucky lunar magnet mango maple marble meadow melon mentor metal ' +
  'meteor mint mirror model monkey mosaic motor muffin music napkin nectar needle nickel noble north ' +
  'novel nutmeg oasis ocean olive omega onion opal orbit orchid otter oven owl paddle palace panda ' +
  'paper parade parrot pastel peach pearl pebble pepper piano pilot pine pixel planet plaza plum poem ' +
  'polar pony poppy prism pulse puzzle quartz quest quiet quilt rabbit radar radio raven ribbon river ' +
  'robin rocket rose ruby saddle salad salmon sandal satin scarf shadow shell signal silver sketch ' +
  'slate solar spark spice spoon spruce stable storm sugar summit sunset swan table tango temple ' +
  'thunder tiger timber toast topaz tower tulip turtle velvet violet walnut wave willow window zebra'
).split(' ');

export function generatePassword(words = 6) {
  const out = [];
  const limit = Math.floor(0x100000000 / WORDS.length) * WORDS.length; // avoids bias
  while (out.length < words) {
    const [n] = crypto.getRandomValues(new Uint32Array(1));
    if (n < limit) out.push(WORDS[n % WORDS.length]);
  }
  return out.join('-');
}

export const WORD_COUNT = WORDS.length;
