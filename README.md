# Christmas Minigames

**Level:** 🟢 Beginner-friendly

To create an engaging experience on Christmas Eve before the service begins and while people are entering the auditorium, we will create a "pre-show / halftime game" in which all members of the congregation can go a website on their phone and play a set of minigames.

## Minigames

Tug of war: Split the audience into two teams, whichever team clicks the button on their phone the most wins after a set amount of time or whenever one team's total clicks is above a threshold compared to the other team.

Present sorting: Split the audience into two teams, each player has to sort presents by their colours or shapes. The player who sorts the most presents among the winning team wins a prize.

Cookie factory: Split the audience into four teams, each team has a department (batter mixing, chocolate chips, baking cookies, plating). When one person from a team finishes their task, the next available person from the next team receives the cookie and performs the next task. Working together, the audience tries to plate as many cookies as possible.

Snowball fight (need to add this): Split the audience into two teams (or a free for all), each player from a team swipes a snowball up from their phone, it has a chance to hit a random player from the other team giving them a cooldown, and the person with the most hits from the winning team wins a prize.

## Running the minigames

Start the Python server with `python -m http.server` and the game server with `python ./server.py`.

Once the server is running, you can access the admin panel at the root or `/admin` endpoint. From there you can start games, manage players, and access the public host screen.

Alternatively you can access the games with the following endpoints:

- Tug of war: `/rope`
- Present sorting: `/sort`
- Cookie factory: `/cookie`
- **To access the public host screens, add `/host` to one of those endpoints (ex. `/rope/host`)**
