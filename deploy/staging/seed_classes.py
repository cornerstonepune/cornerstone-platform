"""Grade 1 and Grade 3 of the made-up school, as full as Grade 2 (seed_story.py), so each coordinator who tries the demo site has a class
of their own to work in: its activities, its papers and what adults noticed of one child. Data only; `seed_story.py` writes it. Every
name and word here is invented."""

# A family for each of the two classes, beside seed_story's Sathaye: (last name, mother, father, [(child, programme)])
FAMILIES = [
    ("Limaye", "Sonal", "Abhijit", [("Tara", "Grade 1")]),
    ("Phadke", "Manasi", "Rohit", [("Ishaan", "Grade 3")]),
]

# (code, subject, strand, name, objective, steps, levels 0-3, materials), as seed_story.ACTIVITIES
GRADE_1 = [
    ("NUM-1", "NUM", "Maths", "Make ten on the ten frame", "Children add two one-digit numbers by filling a ten first.",
     ["Give each pair a ten frame and 20 counters.", "Put 8 on the frame. Hold 5 in your hand. How many fill the frame?", "Move 2 to make ten. Say it together: ten and three more is thirteen.",
      "Pairs do 9 + 4, 7 + 6 and 8 + 8.", "Each child draws one of them in the book."],
     ["Counts every counter from one", "Fills the ten when shown", "Fills the ten alone and says the answer", "Explains why ten is a good place to stop"], [("TEN-FRAMES", 11), ("COUNTERS", 220)]),
    ("NUM-2", "NUM", "Maths", "Domino match: pairs that make ten", "Children know the pairs of numbers that make 10.",
     ["Spread the dominoes face up.", "Find two sides that make ten. Say the pair aloud.", "Write the pair on the class chart if nobody has found it.", "Play again, faster."],
     ["Counts the dots on both sides", "Finds one pair with help", "Finds four pairs", "Knows every pair without counting"], [("NUMBER-CARDS", 4), ("CHART-PAPER", 2)]),
    ("NUM-3", "NUM", "Maths", "Frog jumps back", "Children take away a small number by jumping back on a number line.",
     ["Draw a line from 0 to 20 on the floor.", "One child is the frog and stands on 14.", "The class calls: back 3! Count each jump aloud.", "Write 14 - 3 = 11 on the board.", "Pairs play with number cards."],
     ["Jumps but loses count", "Jumps back with help", "Jumps back and reads the answer", "Says the answer first, then checks with a jump"], [("NUMBER-CARDS", 5), ("CONES", 10)]),
    ("ENG-1", "ENG", "English", "Sound hunt: sh, ch, th", "Children hear and read words that begin with sh, ch and th.",
     ["Say three words: ship, chip, thin. What is different at the start?", "Hunt in the room for things that start with each sound.", "Sort the picture cards into three rows.", "Read the row together."],
     ["Hears the sound when it is repeated", "Sorts with a friend", "Sorts alone and reads three words", "Thinks of a new word for each sound"], [("STORY-CARDS", 3)]),
    ("ENG-2", "ENG", "English", "My weekend in two sentences", "Children say, then write, two sentences with a capital letter and a full stop.",
     ["Tell your partner one thing you did.", "The partner tells it back to you.", "Write it in two sentences.", "Check together: capital letter, spaces, full stop."],
     ["Tells it but does not write", "Writes a few words", "Writes two sentences", "Joins two ideas with and or but"], [("A4-PAPER", 22)]),
    ("SCI-1", "SCI", "Science", "Sink or float?", "Children guess, test and record what sinks and what floats.",
     ["Show five things. Each child guesses first with a thumb up or down.", "Test one at a time in the tub.", "Put a tick on the class chart.", "Ask: is it the big things that sink?"],
     ["Plays with the water", "Says what happened", "Guesses, tests and records", "Notices that size is not the reason"], [("CLEAR-CUPS", 12), ("CHART-PAPER", 2)]),
    ("HIN-1", "HIN", "Hindi", "आ की मात्रा", "बच्चे आ की मात्रा वाले शब्द पढ़ते हैं।", ["चित्र देखकर नाम बोलिए: आम, नाक, कान।", "ज़मीन पर मात्रा बनाइए।", "शब्द कार्ड जोड़ी में पढ़िए।"],
     ["चित्र का नाम बोलता है", "मदद से पढ़ता है", "अकेले पढ़ता है", "नया शब्द बनाता है"], [("STORY-CARDS", 3)]),
    ("GP-1", "GP", "Global perspectives", "People who help us", "Children name people who help at school and say how.", ["Walk to the kitchen, the gate and the office.", "Ask each person one question.", "Draw one helper and what they do.", "Make a thank-you card."],
     ["Names one helper", "Says what one helper does", "Says how two people help", "Asks a good question of their own"], [("A4-PAPER", 22), ("CRAYONS", 5)]),
    ("ART-1", "ART", "Visual Arts", "Leaf printing", "Children print with leaves and look closely at the lines.", ["Collect two leaves of different shapes.", "Paint the side with the raised lines.", "Press, wait, lift slowly.", "Say what you can see in the print."],
     ["Paints the leaf", "Makes one print", "Makes a clear print and names two lines", "Plans a pattern with two leaves"], [("POSTER-COLOURS", 3), ("PAINT-BRUSHES", 11), ("CHART-PAPER", 5)]),
    ("PE-1", "PE", "Physical education", "Balance and hop", "Children balance on one foot and hop five times without falling.", ["Warm up: walk like a crane.", "Stand on one foot while a friend counts.", "Hop from cone to cone.", "Change feet."],
     ["Holds a friend's hand", "Balances for three counts", "Hops five times", "Hops on either foot and lands softly"], [("CONES", 12)]),
    ("MUS-1", "MUS", "Music", "Loud and soft", "Children hear and make loud and soft sounds.", ["Clap loud. Clap soft.", "Sing one line of the Sports Day song each way.", "One child leads with their hand: up is loud, down is soft."], ["Claps along", "Changes with help", "Follows the leader's hand", "Leads the class"], []),
    ("COM-1", "COM", "Primary Computing", "Put the steps in order", "Children put the steps of a job in the right order.", ["Mix up five cards: how to brush your teeth.", "Pairs put them in order.", "Take one card away. What goes wrong?"], ["Orders two cards", "Orders five with help", "Orders five alone", "Says why a missing step matters"], [("STORY-CARDS", 3)]),
    ("MAR-1", "MAR", "Marathi", "रंग आणि फळे", "मुले रंग आणि फळांची नावे सांगतात.", ["फळांची चित्रे दाखवा.", "रंग विचारा.", "जोडीत प्रश्न विचारा."], ["एक फळ सांगतो", "दोन फळे सांगतो", "रंग आणि फळ सांगतो", "मित्राला प्रश्न विचारतो"], [("STORY-CARDS", 2)]),
]  # fmt: skip

GRADE_3 = [
    ("NUM-1", "NUM", "Maths", "Open a hundred: take away with two exchanges", "Children take away three-digit numbers when both the ones and the tens are not enough.",
     ["Lay out 432 on the place value mat: 4 hundreds, 3 tens, 2 ones.", "Take 158 away. Start with the ones: 2 is not enough, so exchange one ten for ten ones.", "Now the tens: 2 is not enough, so exchange one hundred for ten tens.",
      "Take away and count what is left: 274.", "Pairs do 523 - 267 and 610 - 345. One moves the blocks, one writes. Then swap."],
     ["Takes the smaller digit from the bigger one", "Exchanges once with help", "Exchanges twice and gets the answer", "Checks by adding back and explains each exchange"], [("PLACE-VALUE-MATS", 10), ("BASE-TEN-BLOCKS", 5)]),
    ("NUM-2", "NUM", "Maths", "Arrays in the garden", "Children see multiplication as equal rows.",
     ["Plant 3 rows of 4 counters.", "Turn the paper. Now it is 4 rows of 3. Is it the same number?", "Write both: 3 x 4 and 4 x 3.", "Each pair plans a garden of 24 plants in as many ways as they can."],
     ["Counts every plant", "Makes equal rows", "Writes the multiplication", "Finds every way to make 24 and knows they are all found"], [("COUNTERS", 240), ("A4-PAPER", 20)]),
    ("NUM-3", "NUM", "Maths", "Measure the corridor", "Children guess, then measure length in metres and centimetres.",
     ["Guess first and write it down.", "Measure with a 30 cm ruler, end to end.", "Record in centimetres, then in metres and centimetres.", "Compare with another group. Why are they different?"],
     ["Leaves gaps between rulers", "Measures with help", "Measures and records in both units", "Explains why two groups got different answers"], [("RULERS-30CM", 20)]),
    ("ENG-1", "ENG", "English", "Story spine: once, every day, until one day", "Children plan and tell a story with a beginning, a problem and an ending.",
     ["Tell a short story with the five starters on the board.", "Pairs pick a picture card and fill in the starters.", "Tell it to another pair.", "Write the best two parts."],
     ["Names the characters", "Tells the beginning", "Tells the problem and the ending", "Gives a reason why the problem happened"], [("STORY-CARDS", 5), ("A4-PAPER", 20)]),
    ("ENG-2", "ENG", "English", "Find the proof", "Children answer a question about a passage and point to the line that proves it.",
     ["Read the passage alone, then in pairs.", "Ask: was the shopkeeper honest?", "Put a finger on the line that tells you.", "Write: I know this because."],
     ["Answers without looking back", "Finds the line with help", "Finds the line and copies it", "Explains the proof in own words"], [("A4-PAPER", 20)]),
    ("SCI-1", "SCI", "Science", "Which paper drinks fastest?", "Children plan a fair test with one thing changed.",
     ["Show three papers: tissue, chart paper, A4.", "Ask: what must stay the same? Agree on size, water and time.", "Dip, wait one minute, measure how high the water climbed.", "Draw a bar for each paper."],
     ["Dips the paper", "Measures with help", "Keeps the test fair and records", "Says what would make it unfair"], [("CLEAR-CUPS", 15), ("CHART-PAPER", 3), ("RULERS-30CM", 5)]),
    ("HIN-1", "HIN", "Hindi", "विलोम शब्द का खेल", "बच्चे विलोम शब्द पहचानते और वाक्य में लिखते हैं।", ["कार्ड बाँटिए: दिन, रात, ऊपर, नीचे।", "अपना जोड़ीदार ढूँढिए।", "दोनों शब्दों से एक वाक्य लिखिए।"],
     ["एक जोड़ी पहचानता है", "मदद से तीन जोड़ी", "पाँच जोड़ी अकेले", "दोनों शब्दों से वाक्य बनाता है"], [("STORY-CARDS", 3)]),
    ("GP-1", "GP", "Global perspectives", "Where does our water go?", "Children count the water used in a day and suggest one change.", ["List every time you used water today.", "Count in bottles.", "Make a group bar chart.", "Agree on one thing to change this week."],
     ["Names one use", "Lists five uses", "Counts and compares", "Suggests a change and says how to check it"], [("CHART-PAPER", 5), ("CRAYONS", 5)]),
    ("ART-1", "ART", "Visual Arts", "Warli figures for our wall", "Children draw people in motion using triangles and lines.", ["Look at a Warli painting. Which shapes can you find?", "Draw one person from two triangles.", "Make the person run, dance or carry.", "Join your figures into one village."],
     ["Draws a stick figure", "Uses two triangles", "Shows the figure moving", "Plans a scene with others"], [("POSTER-COLOURS", 2), ("PAINT-BRUSHES", 10), ("CHART-PAPER", 5)]),
    ("PE-1", "PE", "Physical education", "Relay practice: pass inside the box", "Children pass a baton at speed inside a marked box.", ["Warm up: two rounds.", "Mark a box with four cones.", "Pass while jogging, inside the box.", "Race. A dropped baton starts again."],
     ["Stops to pass", "Passes while walking", "Passes while jogging", "Times the run so nobody slows down"], [("RELAY-BATONS", 5), ("CONES", 12)]),
    ("MUS-1", "MUS", "Music", "Rhythm of four", "Children keep a four-beat rhythm in two groups.", ["Clap 1, stamp 2, 3, 4.", "Split into two groups: one claps, one stamps.", "Swap without stopping."], ["Follows a friend", "Keeps one part", "Keeps the part while others do another", "Makes a new rhythm for the class"], []),
    ("COM-1", "COM", "Primary Computing", "Repeat it: drawing with loops", "Children use repeat to draw a shape with fewer steps.", ["Write the steps to walk a square.", "Circle the steps that are the same.", "Write it again using: repeat 4 times.", "Try a triangle."], ["Walks the square", "Writes every step", "Uses repeat", "Uses repeat for a new shape"], [("CONES", 8), ("A4-PAPER", 20)]),
    ("MAR-1", "MAR", "Marathi", "बाजारातला संवाद", "मुले बाजारातला छोटा संवाद बोलतात.", ["दुकानदार आणि ग्राहक निवडा.", "भाव विचारा आणि सांगा.", "भूमिका बदला."], ["एक शब्द बोलतो", "एक वाक्य बोलतो", "पूर्ण संवाद बोलतो", "नवीन वाक्य जोडतो"], []),
]  # fmt: skip

# What to watch for, the last part of an activity's page: code -> (the idea, [(keyword, how it looks)])
WATCH = {
    "G1-NUM-1": ("Ten is a friendly number. A child who fills the ten first will later add 28 + 5 without counting on fingers.", [("counts all", "Touches every counter from one again"), ("moves too many", "Takes 5 across when only 2 fit")]),
    "G1-NUM-2": ("Pairs that make ten are used in every sum that follows.", [("counts dots", "Counts both sides each time"), ("one pair only", "Always finds 5 and 5")]),
    "G1-NUM-3": ("Taking away is moving back; the number we land on is what is left.", [("counts the start", "Says 14 as the first jump and lands on 12"), ("jumps forward", "Moves up the line")]),
    "G1-ENG-1": ("Two letters can make one sound.", [("splits it", "Reads s and h apart"), ("sh for ch", "Says ship for chip")]),
    "G1-SCI-1": ("What a thing is made of decides, not only its size.", [("big sinks", "Says every big thing sinks"), ("changes the guess", "Changes the guess after seeing the test")]),
    "G2-NUM-1": ("One ten is the same as ten ones. Opening a bundle does not change how many there are.", [("smaller from bigger", "Writes 42 - 17 as 35: takes 2 from 7"), ("forgets the ten", "Opens the ten but still counts 4 tens")]),
    "G2-NUM-2": ("Jumps can be of any size. Tens first is quicker.", [("ones only", "Draws 23 little jumps"), ("wrong way", "Jumps forward to take away")]),
    "G2-NUM-3": ("A story becomes a sum only when the child knows what is being asked.", [("adds always", "Adds even when asked what is left"), ("forgets one item", "Totals only the last two")]),
    "G2-ENG-1": ("A describing word tells how a thing looks, feels, smells or sounds.", [("names it", "Says ball instead of round"), ("same word", "Uses nice for everything")]),
    "G2-SCI-1": ("A fair test changes one thing and keeps the rest the same.", [("waters all", "Gives water to every cup"), ("no guess", "Does not say what will happen first")]),
    "G3-NUM-1": ("Each exchange keeps the number the same: 432 is also 3 hundreds, 12 tens and 12 ones.", [("smaller from bigger", "Writes 326 for 432 - 158"), ("one exchange only", "Opens the ten but not the hundred"), ("zero in the tens", "Gets stuck at 610 - 345")]),
    "G3-NUM-2": ("Turning the array does not change how many: 3 x 4 is 4 x 3.", [("unequal rows", "Rows of different lengths"), ("adds the sides", "Says 3 rows of 4 is 7")]),
    "G3-NUM-3": ("Measuring starts from zero and leaves no gaps.", [("starts at 1", "Puts the edge at the 1 mark"), ("gaps", "Leaves space between two rulers")]),
    "G3-ENG-2": ("An answer about a passage needs a line from the passage.", [("own opinion", "Says I think, with no line"), ("copies all", "Copies the whole paragraph")]),
    "G3-SCI-1": ("Only the paper changes. Size, water and time stay the same.", [("different sizes", "Cuts strips of different widths"), ("reads early", "Measures before the minute is over")]),
}  # fmt: skip

# What adults saw of the one child each class's story follows: seed_story.SEEN's shape, without who saw it
SEEN = {
    "Tara": [
        (30, "independence", "waits_for_adult", "amber", "Sat with the box closed until I came. Opened it herself when I said try once.", "typed"),
        (22, "curiosity", "asks_why", "green", "Asked why the big stone sank and the big boat did not.", "voice"),
        (17, "independence", "waits_for_adult", "amber", "Would not start the drawing until I sat next to her.", "voice"),
        (12, "critical_thinking", "spots_patterns", "green", "Saw that 9 + 4 and 4 + 9 give the same answer and told her table.", "voice"),
        (9, "independence", "waits_for_adult", "amber", "Waited for me to find her page. Found it alone when I pointed at the number.", "typed"),
        (6, "empathy", "helps_others", "green", "Shared her crayons with a child who had forgotten his.", "typed"),
        (4, "curiosity", "asks_why", "green", "Asked why leaves have lines, then found the same lines on her hand.", "voice"),
        (2, "curiosity", "asks_why", "green", "Asked how the bus driver knows where every child lives.", "voice"),
    ],
    "Ishaan": [
        (28, "self_control", "pushes_in", "amber", "Called out the answer five times before others could think.", "typed"),
        (21, "critical_thinking", "tries_another_way", "green", "Checked 432 take away 158 by adding back. Nobody had asked him to.", "voice"),
        (15, "self_control", "pushes_in", "amber", "Took the baton out of a friend's hand in relay practice.", "typed"),
        (10, "empathy", "helps_others", "green", "Explained the second exchange to a friend with blocks, without giving the answer.", "voice"),
        (7, "critical_thinking", "tries_another_way", "green", "Found six ways to make a garden of 24 and said there can be no more.", "voice"),
        (5, "self_control", "waits_turn", "green", "Kept his hand up and waited. I thanked him after class.", "voice"),
        (2, "critical_thinking", "tries_another_way", "green", "Said our water test was not fair because one strip was wider.", "voice"),
    ],
}  # fmt: skip

# The two classes' papers: (skill set, level, school days ago), oldest first
PAPERS = {
    "G1": [("ADD.1D1D", "Easy", 34), ("ADD.1D1D", "Medium", 22), ("SUB.1D1D", "Medium", 12), ("ADD.2D1D", "Easy", 4)],
    "G3": [("ADD.3D3D", "Medium", 31), ("SUB.3D1D", "Medium", 20), ("SUB.3D2D", "Medium", 11), ("SUB.3D3D", "Medium", 4)],
}
# which sums the followed child gets wrong on each
SLIPS = {"G1": ((1, 5, 8), (3, 7), (0, 2, 6, 9), (4,)), "G3": ((2, 6), (1, 4, 9), (0, 3, 7), (5, 8))}
# the followed child's notes for her parents, by paper: (what she does now, what comes next, what to do at home); [child] is put in by the page
SAYS = {
    "G1": {
        1: (["[child] adds two small numbers and tells you how she did it.", "She has started to fill a ten first."], ["With 7 and 8 she still counts every one."], ["Put 8 spoons on the table and 5 in your hand. Ask [child] how many she needs to make ten."]),
        3: (["[child] adds a small number to a two-digit number without starting from one."], ["When the ones make more than ten she slows down. We are using the ten frame."], ["On the stairs, ask [child] what comes 4 steps after 13."]),
    },
    "G3": {
        1: (["[child] takes a one-digit number away from a three-digit number and writes each step."], ["He sometimes forgets to make the tens one less after an exchange."], ["Ask [child] to teach you 342 take away 7, slowly. Ask him where the ten went."]),
        3: (["[child] exchanges a ten and a hundred in the same sum.", "He checks his answer by adding back."], ["A zero in the middle, like 604 take away 258, still needs practice."], ["Look at two prices in a bill. Ask [child] how much more one is than the other, and to check it."]),
    },
}  # fmt: skip
# three more children's notes, written and waiting for the educator to read
DRAFT = {
    "G1": (["[child] adds a one-digit number to a two-digit number."], ["Making a ten first will help when the ones are big."], ["Play a board game with two dice and ask [child] to add them without counting the dots."]),
    "G2": (["[child] lines up the tens and the ones and starts with the ones."], ["Opening a ten when the ones are not enough still needs practice."], ["Make 42 with ten rupee notes and coins, and take 17 away together."]),
    "G3": (["[child] lines up hundreds, tens and ones and starts with the ones."], ["Two exchanges in one sum still need practice."], ["Make 432 with notes and coins, and take 158 away together."]),
}  # fmt: skip
# the worksheet the sample papers are filled in on
SAMPLE = {"G1": ("SUB.2D1D", "Easy"), "G2": ("SUB.2D2D", "Medium"), "G3": ("SUB.3D3D", "Medium")}
