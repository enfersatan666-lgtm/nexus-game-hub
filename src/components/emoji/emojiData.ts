/**
 * Lightweight unicode emoji dataset (no npm package). One emoji per line:
 * `<emoji> <name> [keyword ...]`. The first token is the emoji, the second its
 * snake_case name (used for ':name:' autocomplete), the rest are search keywords.
 */
import type { EmojiEntry } from '@/lib/emoji';

export interface EmojiCategory {
  id: string;
  label: string;
  icon: string;
}

export const EMOJI_CATEGORIES: EmojiCategory[] = [
  { id: 'smileys', label: 'Smileys', icon: '😀' },
  { id: 'people', label: 'People', icon: '👋' },
  { id: 'animals', label: 'Animals & Nature', icon: '🐶' },
  { id: 'food', label: 'Food & Drink', icon: '🍔' },
  { id: 'activities', label: 'Activities & Games', icon: '🎮' },
  { id: 'travel', label: 'Travel & Places', icon: '🚀' },
  { id: 'objects', label: 'Objects', icon: '💡' },
  { id: 'symbols', label: 'Symbols', icon: '❤️' },
  { id: 'flags', label: 'Flags', icon: '🏁' },
];

const RAW: Record<string, string> = {
  smileys: `
😀 grinning happy smile
😃 smiley happy joy
😄 smile happy laugh
😁 grin teeth happy
😆 laughing satisfied haha
😅 sweat_smile nervous relief
🤣 rofl rolling lol funny
😂 joy tears laugh lol
🙂 slight_smile fine
🙃 upside_down silly sarcasm
😉 wink flirt
😊 blush happy shy
😇 innocent angel halo
🥰 smiling_hearts love adore
😍 heart_eyes love crush
🤩 star_struck wow excited
😘 kissing_heart kiss love
😗 kissing
😚 kissing_closed_eyes
😙 kissing_smiling_eyes
😋 yum tasty delicious
😛 tongue playful
😜 wink_tongue crazy silly
🤪 zany crazy wild
😝 squinting_tongue
🤑 money_mouth rich
🤗 hugging hug
🤭 hand_over_mouth oops giggle
🤫 shushing quiet secret
🤔 thinking hmm think
🤐 zipper_mouth secret silent
🤨 raised_eyebrow suspicious skeptical
😐 neutral meh
😑 expressionless blank
😶 no_mouth silent speechless
😏 smirk sly
😒 unamused bored annoyed
🙄 eye_roll whatever
😬 grimace awkward
🤥 lying pinocchio liar
😌 relieved calm
😔 pensive sad
😪 sleepy tired
🤤 drooling
😴 sleeping zzz sleep
😷 mask sick medical
🤒 thermometer sick fever
🤕 bandage hurt injured
🤢 nauseated sick gross
🤮 vomiting sick puke
🤧 sneezing sick cold
🥵 hot overheated
🥶 cold freezing
🥴 woozy drunk dizzy
😵 dizzy knocked_out
🤯 mind_blown exploding_head wow
🤠 cowboy hat
🥳 partying party celebrate birthday
😎 sunglasses cool
🤓 nerd geek glasses
🧐 monocle curious
😕 confused
😟 worried
🙁 slight_frown sad
☹️ frown sad
😮 open_mouth surprised wow
😯 hushed surprised
😲 astonished shocked
😳 flushed embarrassed blush
🥺 pleading puppy_eyes please
😦 frowning_open
😧 anguished
😨 fearful scared
😰 anxious sweat worried
😥 sad_relieved disappointed
😢 cry sad tear
😭 sob crying loud
😱 scream shocked fear
😖 confounded
😣 persevering struggling
😞 disappointed sad
😓 downcast_sweat
😩 weary tired
😫 tired exhausted
🥱 yawn bored sleepy
😤 triumph steam angry
😡 rage angry mad red
😠 angry mad
🤬 cursing swearing angry
😈 smiling_devil imp evil
👿 angry_devil imp
💀 skull dead
☠️ skull_crossbones danger death
💩 poop poo
🤡 clown
👹 ogre monster
👺 goblin
👻 ghost halloween boo
👽 alien ufo
👾 space_invader alien game arcade
🤖 robot bot
😺 cat_smile
😸 cat_grin
😹 cat_joy
😻 cat_heart_eyes
😼 cat_smirk
😽 cat_kiss
🙀 cat_weary
😿 cat_cry
😾 cat_pouting
🙈 see_no_evil monkey
🙉 hear_no_evil monkey
🙊 speak_no_evil monkey
🫠 melting
🫡 salute
🫢 peeking
🫣 peeking_eye
🥹 holding_back_tears touched
🫤 diagonal_mouth skeptical
`,
  people: `
👋 wave hello hi bye
🤚 raised_back_hand stop
🖐️ hand_splayed five
✋ raised_hand stop high_five
🖖 vulcan spock
👌 ok_hand perfect
🤌 pinched_fingers italian
🤏 pinching_hand small tiny
✌️ victory peace
🤞 crossed_fingers luck hope
🤟 love_you_gesture
🤘 rock_on metal horns
🤙 call_me shaka
👈 point_left
👉 point_right
👆 point_up
🖕 middle_finger
👇 point_down
☝️ index_up
👍 thumbsup like yes plus_one approve
👎 thumbsdown dislike no minus_one
✊ fist power
👊 punch fist bump
🤛 left_fist
🤜 right_fist
👏 clap applause bravo
🙌 raised_hands hooray celebrate
👐 open_hands
🤲 palms_up
🤝 handshake deal agreement
🙏 pray thanks please folded_hands
✍️ writing_hand
💅 nail_polish
🤳 selfie
💪 muscle strong flex biceps
🦾 mechanical_arm
🧠 brain smart
👀 eyes look watching
👁️ eye
👅 tongue
👄 mouth lips
👶 baby
🧒 child
👦 boy
👧 girl
🧑 person adult
👨 man
👩 woman
🧓 older_person
👴 old_man
👵 old_woman
🧔 beard
👱 blond
🕵️ detective spy
👮 police cop
👷 construction_worker
💂 guard
🧑‍💻 technologist developer coder programmer
🧑‍🚀 astronaut
🧑‍🎤 singer rockstar
🧑‍🎨 artist
👸 princess
🤴 prince
🦸 superhero
🦹 supervillain
🧙 mage wizard
🧚 fairy
🧛 vampire
🧜 merperson
🧝 elf
🧞 genie
🧟 zombie
💆 massage
🏃 running runner
💃 dancer dance
🕺 man_dancing dance
🧘 lotus_position meditate yoga
🛀 bath
👪 family
💑 couple_heart
💏 kiss_couple
🗣️ speaking_head talk
👤 silhouette user
👥 silhouettes users group
🫂 hug_people
👣 footprints
🙋 raising_hand question
🙇 bow
🤦 facepalm
🤷 shrug idk
💁 information_desk
🙅 no_gesture
🙆 ok_gesture
🫶 heart_hands
🫰 hand_with_index_and_thumb_crossed
🫵 point_at_viewer
🫱 rightwards_hand
🫲 leftwards_hand
`,
  animals: `
🐶 dog puppy
🐱 cat kitten
🐭 mouse
🐹 hamster
🐰 rabbit bunny
🦊 fox
🐻 bear
🐼 panda
🐨 koala
🐯 tiger
🦁 lion
🐮 cow
🐷 pig
🐸 frog
🐵 monkey
🐔 chicken
🐧 penguin
🐦 bird
🐤 chick
🦆 duck
🦅 eagle
🦉 owl
🦇 bat
🐺 wolf
🐗 boar
🐴 horse
🦄 unicorn
🐝 bee honeybee
🐛 bug caterpillar
🦋 butterfly
🐌 snail
🐞 ladybug
🐜 ant
🕷️ spider
🕸️ web spider_web
🦂 scorpion
🐢 turtle
🐍 snake
🦎 lizard
🦖 trex dinosaur
🦕 sauropod dinosaur
🐙 octopus
🦑 squid
🦐 shrimp
🦀 crab
🐡 blowfish
🐠 tropical_fish
🐟 fish
🐬 dolphin
🐳 whale
🐋 whale2
🦈 shark
🐊 crocodile
🐅 tiger2
🐆 leopard
🦓 zebra
🦍 gorilla
🐘 elephant
🦏 rhino
🦛 hippo
🐪 camel
🦒 giraffe
🦘 kangaroo
🐃 water_buffalo
🐂 ox
🐎 racehorse
🐖 pig2
🐏 ram
🐑 sheep
🦙 llama
🐐 goat
🦌 deer
🐕 dog2
🐩 poodle
🐈 cat2
🐓 rooster
🦃 turkey
🦚 peacock
🦜 parrot
🦢 swan
🕊️ dove peace
🐇 rabbit2
🦝 raccoon
🦡 badger
🐿️ chipmunk squirrel
🦔 hedgehog
🐾 paw_prints
🐉 dragon
🌵 cactus
🎄 christmas_tree
🌲 evergreen_tree
🌳 deciduous_tree
🌴 palm_tree
🌱 seedling sprout
🌿 herb
☘️ shamrock clover
🍀 four_leaf_clover luck
🍁 maple_leaf autumn
🍂 fallen_leaf autumn
🍃 leaves wind
🍄 mushroom
🌾 rice_ear
💐 bouquet flowers
🌷 tulip
🌹 rose flower
🥀 wilted_flower
🌺 hibiscus
🌸 cherry_blossom
🌼 blossom
🌻 sunflower
🌞 sun_face
🌝 full_moon_face
🌛 moon_face
🌙 crescent_moon night
🌍 earth_europe globe world
🌎 earth_americas globe
🌏 earth_asia globe
💫 dizzy_star
⭐ star
🌟 glowing_star sparkle
✨ sparkles shine magic
⚡ zap lightning electric
☄️ comet
💥 boom collision explosion
🔥 fire hot lit flame
🌪️ tornado
🌈 rainbow
☀️ sunny sun
⛅ partly_sunny
☁️ cloud
🌧️ rain
⛈️ thunderstorm
❄️ snowflake cold
☃️ snowman
⛄ snowman2
🌊 wave ocean water
💧 droplet water
💦 sweat_drops splash
🫧 bubbles
`,
  food: `
🍏 green_apple
🍎 apple red_apple
🍐 pear
🍊 orange tangerine
🍋 lemon
🍌 banana
🍉 watermelon
🍇 grapes
🍓 strawberry
🫐 blueberries
🍈 melon
🍒 cherries
🍑 peach
🥭 mango
🍍 pineapple
🥥 coconut
🥝 kiwi
🍅 tomato
🍆 eggplant
🥑 avocado
🥦 broccoli
🥬 leafy_green
🥒 cucumber
🌶️ hot_pepper chili
🌽 corn
🥕 carrot
🧄 garlic
🧅 onion
🥔 potato
🍠 sweet_potato
🥐 croissant
🥖 baguette
🍞 bread
🥨 pretzel
🧀 cheese
🥚 egg
🍳 fried_egg cooking
🧈 butter
🥞 pancakes
🧇 waffle
🥓 bacon
🥩 steak
🍗 poultry_leg chicken
🍖 meat_on_bone
🌭 hotdog
🍔 hamburger burger
🍟 fries
🍕 pizza
🥪 sandwich
🌮 taco
🌯 burrito
🥙 stuffed_flatbread
🧆 falafel
🥗 salad
🍝 spaghetti pasta
🍜 ramen noodles
🍲 stew pot
🍛 curry
🍣 sushi
🍱 bento
🥟 dumpling
🍤 fried_shrimp
🍙 rice_ball
🍚 rice
🍘 rice_cracker
🥠 fortune_cookie
🍢 oden
🍡 dango
🍧 shaved_ice
🍨 ice_cream
🍦 soft_ice_cream
🥧 pie
🧁 cupcake
🍰 cake shortcake
🎂 birthday cake
🍮 custard pudding
🍭 lollipop
🍬 candy
🍫 chocolate
🍿 popcorn movie
🍩 doughnut donut
🍪 cookie
🌰 chestnut
🥜 peanuts
🍯 honey
🥛 milk
🍼 baby_bottle
☕ coffee tea hot
🍵 tea matcha
🧃 juice_box
🥤 cup_with_straw soda
🧋 bubble_tea boba
🍶 sake
🍺 beer
🍻 beers cheers
🥂 clinking_glasses champagne toast
🍷 wine
🥃 whisky tumbler
🍸 cocktail
🍹 tropical_drink
🍾 champagne bottle pop
🧊 ice
🥄 spoon
🍴 fork_knife
🍽️ plate
🥢 chopsticks
`,
  activities: `
⚽ soccer football
🏀 basketball
🏈 american_football
⚾ baseball
🥎 softball
🎾 tennis
🏐 volleyball
🏉 rugby
🎱 pool_8_ball billiards
🏓 ping_pong table_tennis
🏸 badminton
🥅 goal_net
🏒 ice_hockey
🏑 field_hockey
🥍 lacrosse
🏏 cricket
⛳ golf
🏹 bow_and_arrow archery
🎣 fishing
🥊 boxing_glove
🥋 martial_arts
🎽 running_shirt
🛹 skateboard
⛸️ ice_skate
🎿 ski
🏂 snowboarder
🏋️ weight_lifting gym
🤸 cartwheel
🏆 trophy winner champion
🥇 gold_medal first
🥈 silver_medal second
🥉 bronze_medal third
🏅 sports_medal
🎖️ military_medal
🎗️ reminder_ribbon
🎫 ticket
🎟️ admission_tickets
🎪 circus_tent
🎭 performing_arts theater
🎨 art palette paint
🎬 clapper movie film
🎤 microphone sing karaoke
🎧 headphones music
🎼 musical_score
🎹 piano keyboard
🥁 drum
🎷 saxophone
🎺 trumpet
🎸 guitar
🪕 banjo
🎻 violin
🎲 game_die dice random
♟️ chess_pawn
🎯 dart bullseye target
🎳 bowling
🎮 video_game controller gaming gamer
🕹️ joystick arcade
🎰 slot_machine casino
🧩 puzzle_piece
🧸 teddy_bear
🪀 yo_yo
🪁 kite
🔮 crystal_ball magic
🪄 magic_wand
🎁 gift present
🎀 ribbon bow
🎊 confetti_ball party
🎉 tada party celebration congrats
🎈 balloon party
🎏 carp_streamer
🎐 wind_chime
🎃 jack_o_lantern halloween
🎆 fireworks
🎇 sparkler
🧨 firecracker
🎄 xmas_tree
🎋 tanabata_tree
🎍 pine_decoration
🎑 moon_viewing
🎎 dolls
🪅 pinata
🪩 mirror_ball disco
`,
  travel: `
🚗 car automobile
🚕 taxi
🚙 suv
🚌 bus
🚎 trolleybus
🏎️ racing_car
🚓 police_car
🚑 ambulance
🚒 fire_engine
🚐 minibus
🚚 truck delivery
🚛 articulated_lorry
🚜 tractor
🏍️ motorcycle
🛵 scooter
🚲 bike bicycle
🛴 kick_scooter
🚨 rotating_light siren alert
🚔 oncoming_police
🚍 oncoming_bus
🚘 oncoming_car
🚖 oncoming_taxi
🚡 aerial_tramway
🚠 mountain_cableway
🚟 suspension_railway
🚃 railway_car
🚋 tram_car
🚞 mountain_railway
🚝 monorail
🚄 high_speed_train
🚅 bullet_train
🚈 light_rail
🚂 locomotive
🚆 train
🚇 metro subway
🚊 tram
🚉 station
✈️ airplane plane flight
🛫 takeoff
🛬 landing
🛩️ small_airplane
💺 seat
🚁 helicopter
🚀 rocket launch space
🛸 flying_saucer ufo
🛰️ satellite
⛵ sailboat
🚤 speedboat
🛥️ motor_boat
🚢 ship
⚓ anchor
⛽ fuel_pump
🚧 construction
🚦 traffic_light
🗺️ world_map
🗿 moai
🗽 statue_of_liberty
🗼 tokyo_tower
🏰 castle
🏯 japanese_castle
🏟️ stadium
🎡 ferris_wheel
🎢 roller_coaster
🎠 carousel
⛲ fountain
⛱️ umbrella_beach
🏖️ beach
🏝️ desert_island
🏜️ desert
🌋 volcano
⛰️ mountain
🏔️ snow_mountain
🗻 mount_fuji
🏕️ camping
⛺ tent
🏠 house home
🏡 house_garden
🏢 office building
🏥 hospital
🏦 bank
🏨 hotel
🏪 convenience_store
🏫 school
🏭 factory
🌆 cityscape dusk
🌇 sunset
🌃 night_with_stars city
🌉 bridge_night
🌌 milky_way galaxy
🌠 shooting_star wish
🌅 sunrise
🌄 sunrise_mountains
`,
  objects: `
⌚ watch
📱 phone mobile smartphone
💻 laptop computer
⌨️ keyboard
🖥️ desktop_computer pc monitor
🖨️ printer
🖱️ mouse_computer
🖲️ trackball
💽 minidisc
💾 floppy_disk save
💿 cd
📀 dvd
📷 camera photo
📸 camera_flash
📹 video_camera
🎥 movie_camera
📞 telephone phone
☎️ telephone2
📺 tv television
📻 radio
🎙️ studio_microphone podcast
🎚️ level_slider
🎛️ control_knobs
⏱️ stopwatch
⏲️ timer
⏰ alarm_clock
🕰️ mantelpiece_clock
⌛ hourglass
⏳ hourglass_flowing
📡 satellite_antenna
🔋 battery
🔌 plug electric
💡 bulb idea light
🔦 flashlight
🕯️ candle
🧯 fire_extinguisher
💸 money_with_wings
💵 dollar
💴 yen
💶 euro
💷 pound
💰 money_bag
💳 credit_card
💎 gem diamond
⚖️ balance_scale justice
🧰 toolbox
🔧 wrench
🔨 hammer
⚒️ hammer_pick
🛠️ tools
⛏️ pick
🔩 nut_and_bolt
⚙️ gear settings
🧱 brick
⛓️ chains
🧲 magnet
🔫 water_pistol gun
💣 bomb
🔪 knife
🗡️ dagger sword
⚔️ crossed_swords battle
🛡️ shield
🚬 cigarette
⚰️ coffin
🏺 amphora
🧪 test_tube
🧫 petri_dish
🧬 dna
🔬 microscope
🔭 telescope
💊 pill
💉 syringe
🩹 adhesive_bandage
🩺 stethoscope
🚪 door
🛏️ bed
🛋️ couch
🚽 toilet
🚿 shower
🛁 bathtub
🧴 lotion
🧹 broom
🧺 basket
🧻 toilet_paper
🧼 soap
🛒 shopping_cart
🔑 key
🗝️ old_key
🔒 lock locked
🔓 unlocked
🔏 lock_with_pen
🔐 lock_with_key
📦 package box
📫 mailbox
📬 mailbox_with_mail
✉️ envelope mail
📧 e_mail email
📨 incoming_envelope
📩 envelope_with_arrow
📝 memo note write
📄 page_facing_up document
📃 page_with_curl
📑 bookmark_tabs
📊 bar_chart stats
📈 chart_increasing growth up
📉 chart_decreasing down
📋 clipboard
📌 pushpin pin
📍 round_pushpin location
📎 paperclip
🖇️ linked_paperclips
📏 straight_ruler
📐 triangular_ruler
✂️ scissors
🗃️ card_file_box
🗄️ file_cabinet
🗑️ wastebasket trash delete
📁 file_folder
📂 open_file_folder
📅 calendar date
📆 tear_off_calendar
📇 card_index
📒 ledger
📓 notebook
📔 notebook_decorative
📕 closed_book
📖 open_book read
📗 green_book
📘 blue_book
📙 orange_book
📚 books library
🔖 bookmark
🏷️ label tag
📰 newspaper news
🗞️ rolled_up_newspaper
📣 megaphone announcement
📢 loudspeaker
🔔 bell notification
🔕 bell_slash mute
🔊 loud_sound volume speaker
🔉 sound
🔈 speaker
🔇 mute muted
🔍 mag search magnifier
🔎 mag_right search
🧭 compass
🏁 checkered_flag finish race
🚩 triangular_flag
🎌 crossed_flags
🏴 black_flag
🏳️ white_flag surrender
👑 crown king queen
👓 glasses
🕶️ dark_sunglasses
🎓 graduation_cap
🧢 billed_cap
👒 womans_hat
🎩 top_hat
👟 running_shoe sneaker
👑 crown2
💄 lipstick
💍 ring
🎒 backpack
👜 handbag
🧳 luggage
☂️ umbrella
🌂 closed_umbrella
`,
  symbols: `
❤️ heart love red
🧡 orange_heart
💛 yellow_heart
💚 green_heart
💙 blue_heart
💜 purple_heart
🖤 black_heart
🤍 white_heart
🤎 brown_heart
💔 broken_heart
❣️ heart_exclamation
💕 two_hearts
💞 revolving_hearts
💓 beating_heart
💗 growing_heart
💖 sparkling_heart
💘 cupid heart_arrow
💝 gift_heart
💟 heart_decoration
☮️ peace_symbol
✝️ latin_cross
☪️ star_and_crescent
🕉️ om
☸️ wheel_of_dharma
✡️ star_of_david
☯️ yin_yang
♈ aries
♉ taurus
♊ gemini
♋ cancer
♌ leo
♍ virgo
♎ libra
♏ scorpio
♐ sagittarius
♑ capricorn
♒ aquarius
♓ pisces
🆔 id
⚛️ atom
☢️ radioactive
☣️ biohazard
📴 mobile_phone_off
🆚 vs versus
💮 white_flower
㊗️ congratulations
🈴 passing_grade
🅰️ a_blood
🅱️ b_blood
🆎 ab_blood
🆑 cl
🅾️ o_blood
🆘 sos help
❌ x cross_mark no
⭕ o circle
🛑 stop_sign
⛔ no_entry
📛 name_badge
🚫 prohibited forbidden
💯 hundred perfect score
💢 anger
♨️ hot_springs
🚷 no_pedestrians
🔞 underage
❗ exclamation
❕ white_exclamation
❓ question
❔ white_question
‼️ double_exclamation
⁉️ exclamation_question
🔅 dim
🔆 bright
⚠️ warning caution
🚸 children_crossing
🔱 trident
⚜️ fleur_de_lis
🔰 beginner
♻️ recycle
✅ white_check_mark check done yes
☑️ ballot_check
✔️ heavy_check_mark
❎ cross_mark_button
➕ plus
➖ minus
➗ divide
✖️ multiply
♾️ infinity
💲 dollar_sign
💱 currency_exchange
™️ trade_mark tm
©️ copyright
®️ registered
〰️ wavy_dash
➰ curly_loop
➿ double_curly_loop
🔚 end
🔙 back
🔛 on
🔝 top
🔜 soon
✳️ eight_spoked_asterisk
✴️ eight_pointed_star
❇️ sparkle
🔱 trident2
🔴 red_circle
🟠 orange_circle
🟡 yellow_circle
🟢 green_circle
🔵 blue_circle
🟣 purple_circle
⚫ black_circle
⚪ white_circle
🟤 brown_circle
🔺 red_triangle_up
🔻 red_triangle_down
🔸 small_orange_diamond
🔹 small_blue_diamond
🔶 large_orange_diamond
🔷 large_blue_diamond
🔳 white_square_button
🔲 black_square_button
▪️ black_small_square
▫️ white_small_square
◼️ black_medium_square
◻️ white_medium_square
⬛ black_large_square
⬜ white_large_square
🟥 red_square
🟧 orange_square
🟨 yellow_square
🟩 green_square
🟦 blue_square
🟪 purple_square
⬆️ arrow_up
↗️ arrow_upper_right
➡️ arrow_right
↘️ arrow_lower_right
⬇️ arrow_down
↙️ arrow_lower_left
⬅️ arrow_left
↖️ arrow_upper_left
↕️ up_down_arrow
↔️ left_right_arrow
🔄 arrows_counterclockwise refresh reload
🔃 arrows_clockwise
🔀 shuffle
🔁 repeat
🔂 repeat_one
▶️ play
⏸️ pause
⏯️ play_pause
⏹️ stop
⏺️ record
⏭️ next_track
⏮️ previous_track
⏩ fast_forward
⏪ rewind
🎦 cinema
📶 signal_strength
📳 vibration_mode
🔟 keycap_10
0️⃣ zero
1️⃣ one
2️⃣ two
3️⃣ three
4️⃣ four
5️⃣ five
6️⃣ six
7️⃣ seven
8️⃣ eight
9️⃣ nine
#️⃣ hash number_sign
*️⃣ asterisk
🔠 uppercase_abcd
🔡 lowercase_abcd
🔤 abc
🆕 new
🆓 free
🆙 up
🆒 cool_button
🆗 ok_button
🆖 ng
🈁 here
🔘 radio_button
💬 speech_balloon chat comment
💭 thought_balloon
🗯️ anger_bubble
💤 zzz sleep
🕐 one_oclock clock
`,
  flags: `
🏁 chequered_flag
🚩 red_flag
🎌 crossed_flags_japan
🏴 pirate_black_flag
🏳️ white_flag_peace
🏳️‍🌈 rainbow_flag pride lgbt
🏴‍☠️ pirate_flag jolly_roger
🇺🇳 un united_nations
🇫🇷 france french flag_fr
🇬🇧 uk united_kingdom british flag_gb
🇺🇸 usa united_states america flag_us
🇩🇪 germany german flag_de
🇪🇸 spain spanish flag_es
🇮🇹 italy italian flag_it
🇵🇹 portugal portuguese flag_pt
🇧🇪 belgium flag_be
🇨🇭 switzerland swiss flag_ch
🇳🇱 netherlands dutch flag_nl
🇱🇺 luxembourg flag_lu
🇨🇦 canada flag_ca
🇲🇦 morocco flag_ma
🇩🇿 algeria flag_dz
🇹🇳 tunisia flag_tn
🇸🇳 senegal flag_sn
🇨🇮 ivory_coast flag_ci
🇨🇲 cameroon flag_cm
🇧🇷 brazil flag_br
🇦🇷 argentina flag_ar
🇲🇽 mexico flag_mx
🇯🇵 japan flag_jp
🇰🇷 south_korea flag_kr
🇨🇳 china flag_cn
🇮🇳 india flag_in
🇷🇺 russia flag_ru
🇺🇦 ukraine flag_ua
🇹🇷 turkey_flag flag_tr
🇸🇪 sweden flag_se
🇳🇴 norway flag_no
🇩🇰 denmark flag_dk
🇫🇮 finland flag_fi
🇵🇱 poland flag_pl
🇮🇪 ireland flag_ie
🇬🇷 greece flag_gr
🇦🇺 australia flag_au
🇳🇿 new_zealand flag_nz
🇿🇦 south_africa flag_za
🇪🇬 egypt flag_eg
🇸🇦 saudi_arabia flag_sa
🇦🇪 uae flag_ae
🇪🇺 european_union eu flag_eu
`,
};

function parse(): EmojiEntry[] {
  const out: EmojiEntry[] = [];
  const seen = new Set<string>();
  for (const [category, block] of Object.entries(RAW)) {
    for (const line of block.split('\n')) {
      const parts = line.trim().split(/\s+/);
      if (parts.length < 2) continue;
      const [char, name, ...keywords] = parts;
      if (seen.has(`${category}:${char}`)) continue;
      seen.add(`${category}:${char}`);
      out.push({ char, name, keywords, category });
    }
  }
  return out;
}

export const EMOJIS: EmojiEntry[] = parse();
