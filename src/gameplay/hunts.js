/**
 * Treasure-hunt objects per map. `hint` is the riddle shown first, `more` is the
 * plainer clue bought with H. `at` is the floor point the object stands on.
 */
export const HUNTS = {
  room: [
    { model: 'key', name: 'Golden Key', at: [4.75, 0, -5.05], hint: 'Homework happens above me. Nobody ever sweeps below me.', more: 'Look on the floor underneath the study desk.' },
    { model: 'robot', name: 'Tin Robot', at: [-6.6, 0, 1.75], hint: 'BEEP. My hiding spot drinks water but never leaves its pot. BOOP.', more: 'Behind the potted plant on the west wall.' },
    { model: 'rocket', name: 'Toy Rocket', at: [3.42, 0.78, -5.28], hint: 'Ten, nine, eight… My launch pad is where the laptop sleeps.', more: 'On top of the study desk. Take the striped ramp.' },
    { model: 'crown', name: 'Lost Crown', at: [-5.65, 0.555, -4.6], hint: 'A king must rest. Walk the plank to the softest kingdom in the room.', more: 'On the bed, near the pillows.' },
    { model: 'dino', name: 'Baby Dino', at: [5.8, 0, 5.15], hint: 'Extinct? I am only shy. A tall, bright guard watches my corner.', more: 'South-east corner, behind the floor lamp by the sofa.' },
    { model: 'magnifier', name: 'Magnifying Glass', at: [6.65, 0, -2.75], hint: 'Elementary! I lie beside a thousand stories, behind a cardboard fort.', more: 'Between the bookshelf and the box stack, east wall.' },
    { model: 'watch', name: 'Pocket Watch', at: [-6.75, 0, 2.5], hint: 'Tick, tock. My big brother hangs on the wall right above me.', more: 'On the floor directly under the wall clock.' },
    { model: 'duck', name: 'Rubber Duck', at: [-1.95, 0, -5.2], hint: 'I like a view of the sky and the company of a big red chest.', more: 'Under the window, right next to the toy chest.' },
    { model: 'cookie', name: 'Dropped Cookie', at: [-0.55, 0, 5.15], hint: 'Somebody left in a hurry and dropped their snack on the way out.', more: 'Beside the door on the south wall.' },
    { model: 'gem', name: 'Blue Diamond', at: [6.72, 0, 0.2], hint: 'I sparkle in the gap between the stories and the screen.', more: 'Between the bookshelf and the TV stand.' },
  ],
  park: [
    { model: 'acorn', name: 'Giant Acorn', at: [3.1, 0, -13.35], hint: 'A squirrel hid me behind a trunk, right up against the northern fence.', more: 'Behind the tree in the middle of the north fence.' },
    { model: 'duck', name: 'Rubber Duck', at: [-12.9, -1.54, -9.2], hint: 'Quack! They drained my bath, so I am sulking at the deepest end.', more: 'Deep (west) end of the empty swimming pool.' },
    { model: 'gem', name: 'Blue Diamond', at: [9, -0.59, -2.3], hint: 'Fish swim over me. Hold your breath and drive.', more: 'On the bottom of the long fish pond.' },
    { model: 'horseshoe', name: 'Lucky Horseshoe', at: [-4.2, 0, 11.2], hint: 'Back and forth, back and forth. Two seats fly over my head.', more: 'Under the swings.' },
    { model: 'lantern', name: 'Old Lantern', at: [16.45, 0, 3.35], hint: 'I went to visit my tall cousin, who shines alone in the far east.', more: 'At the foot of the lamp post by the east fence.' },
    { model: 'coin', name: 'Gold Coin', at: [-12.4, 0.01, 7.95], hint: 'Pirates bury gold in sand. Search beneath the wooden castle.', more: 'Under the playground tower.' },
    { model: 'compass', name: 'Brass Compass', at: [-17.2, 0, -13.2], hint: 'My needle points north-west, and I went as far as the fence allowed.', more: 'North-west corner of the park.' },
    { model: 'key', name: 'Golden Key', at: [10.5, 0, 0.62], hint: 'People rest above me while they watch the fish. I fell from a pocket.', more: 'Under the bench beside the long pond.' },
    { model: 'robot', name: 'Tin Robot', at: [6.6, 0, 12.3], hint: 'BEEP. Lost in a jungle taller than any car. Follow the swaying. BOOP.', more: 'In the tall grass, towards its south-west side.' },
    { model: 'crown', name: 'Lost Crown', at: [-12.15, 1.1, 7.9], hint: 'Whoever climbs highest rules the playground, and wears me.', more: 'On the platform of the playground tower. Use the ramp.' },
  ],
  kitchen: [
    { model: 'cheese', name: 'Big Cheese', at: [-7.25, 0, 2.55], hint: 'Squeak! The smallest door in the house leads to the best dinner in the house.', more: 'Inside the mouse hole in the west wall.' },
    { model: 'cupcake', name: 'Cherry Cupcake', at: [5.6, 0.9, -4.05], hint: 'Baked with love, cooling in the high corner where two worktops meet.', more: 'North-east corner, up on the counter. Use the long ramp.' },
    { model: 'spoon', name: 'Golden Spoon', at: [3.5, 0, 0.1], hint: 'I slid off my plate and nobody looked down. Four legs surround me.', more: 'On the floor under the dining table.' },
    { model: 'egg', name: 'Golden Egg', at: [-5.7, 0, -4.05], hint: 'I am hiding from the omelette, in the narrow gap beside something very cold.', more: 'In the corner, to the left of the fridge.' },
    { model: 'teapot', name: "Grandma's Teapot", at: [3.9, 0.6, 0.35], hint: 'Mind the gap! Tea is served across it.', more: 'On the dining table. Jump there from the island.' },
    { model: 'chili', name: 'Red Hot Chili', at: [3.5, 0.9, -4.1], hint: 'I am the second hottest thing up here. The first has four glowing rings.', more: 'On the counter, just right of the hob.' },
    { model: 'strawberry', name: 'Strawberry', at: [-0.95, 0.8, 0.32], hint: 'The rest of the fruit has a bowl. I ran to the edge of the island.', more: 'On top of the kitchen island, west end.' },
    { model: 'cookie', name: 'Forbidden Cookie', at: [-5.15, 0.03, 3.7], hint: 'The dog insists there is no cookie. The dog is sitting on it.', more: 'By the dog bed in the south-west corner.' },
    { model: 'duck', name: 'Rubber Duck', at: [0.4, 0.9, -4.02], hint: 'Bubbles! Where else would a duck be?', more: 'In the sink, up on the counter.' },
    { model: 'key', name: 'Pantry Key', at: [2.9, 0, 4.2], hint: 'Jam above, beans above that. I unlock them, yet I lie on the lowest level.', more: 'On the floor inside the pantry shelves, south wall.' },
  ],
  island: [
    { model: 'chest', name: 'Pirate Treasure', at: [-2.6, 0, 8.6], size: 0.34, hint: 'Every map ends the same way: with a big red letter.', more: 'X marks the spot, on the southern beach.' },
    { model: 'skull', name: "Captain's Skull", at: [0, 0, 0], on: 'deck', hint: 'I went down with my ship. She did not go very far.', more: 'On the deck of the wreck. Take the gangplank.' },
    { model: 'bottle', name: 'Message in a Bottle', at: [-12.2, 0, -1.6], hint: 'The tide carried my letter to where the sun goes down.', more: 'At the water’s edge, far west beach.' },
    { model: 'anchor', name: 'Rusty Anchor', at: [0, 0, 0], on: 'pier', hint: 'A road of planks over the waves. I was left where boats tie up.', more: 'Beside the jump at the end of the pier.' },
    { model: 'starfish', name: 'Pink Starfish', at: [2.2, 0, -10.0], hint: 'Five arms and nowhere to go. I nap among grey stones by the northern sea.', more: 'Between the rocks on the north beach.' },
    { model: 'spyglass', name: 'Spyglass', at: [0, 0, 0], on: 'lighthouse', hint: 'Round and round and round you climb. From here I see everything.', more: 'At the very top of the lighthouse ramp.' },
    { model: 'compass', name: 'Brass Compass', at: [-4.5, 0, -3.6], hint: 'Explorers plant me on the highest green ground they can find.', more: 'On the summit of the grassy hill.' },
    { model: 'coin', name: 'Gold Doubloon', at: [0, 0, 0], on: 'castle', hint: 'The castle has walls of sand, and one coin in its royal treasury.', more: 'Inside the sandcastle courtyard. Find the gate.' },
    { model: 'gem', name: 'Blue Diamond', at: [0, 0, 0], on: 'log', hint: 'A tree that fell long ago, empty as a pipe, but not quite empty.', more: 'Inside the hollow log.' },
    { model: 'lantern', name: "Castaway's Lantern", at: [6.9, 0, 5.2], hint: 'Somebody holidays here: striped shade, a towel, and a light for the evening.', more: 'Next to the towels under the beach umbrellas.' },
  ],
};
