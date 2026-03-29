def validate_bid(current_bid, new_bid, bidding_mode):
    """
    Validate a bid against the current bid.

    Args:
        current_bid: Tuple (count, value) or None.
        new_bid: Tuple (count, value).
        bidding_mode: "standard" or "increase_count_only".

    Returns:
        (is_valid, message)
    """
    count, value = new_bid

    if value < 1 or value > 6:
        return False, "Invalid dice value"

    if count <= 0:
        return False, "Bid count must be at least 1"

    if current_bid is None:
        return True, "Bid accepted"

    prev_count, prev_value = current_bid

    if bidding_mode == "increase_count_only":
        if count <= prev_count:
            return False, "Bid must increase number of dice"
        return True, "Bid accepted"

    if count < prev_count or (count == prev_count and value <= prev_value):
        return False, "Bid must increase"

    return True, "Bid accepted"


def get_wild_bidding_sequence():
    """
    Generate the wild dice bidding sequence.
    Pattern: 1, 1★, 2, 3, 2★, 4, 5, 3★, 6, 7, 4★, ...
    Each star bid is half the next normal bid.
    Returns list of (count, is_star) tuples.
    """
    sequence = []
    normal_count = 1
    group_num = 1
    
    while normal_count <= 100:  # Generate up to 100 normal dice
        if group_num == 1:
            # First group: just 1, then 1★
            sequence.append((normal_count, False))
            normal_count += 1
            sequence.append((group_num, True))
        else:
            # Subsequent groups: 2 normal bids, then star
            sequence.append((normal_count, False))
            normal_count += 1
            sequence.append((normal_count, False))
            normal_count += 1
            sequence.append((group_num, True))
        
        group_num += 1
    
    return sequence


def validate_wild_bid(current_bid, new_bid):
    """
    Validate a bid in wild dice mode.
    Bids must follow the special sequence: 1, 1★, 2, 3, 2★, 4, 5, 3★, etc.

    Args:
        current_bid: Tuple (count, value) or None.
        new_bid: Tuple (count, value). Value 6 represents star (wild).

    Returns:
        (is_valid, message)
    """
    count, value = new_bid

    if count <= 0:
        return False, "Bid count must be at least 1"

    if current_bid is None:
        sequence = get_wild_bidding_sequence()
        for seq_count, seq_is_star in sequence:
            if seq_count == count and seq_is_star == (value == 6):
                return True, "Bid accepted"
        return False, "Invalid bid in wild dice sequence"

    sequence = get_wild_bidding_sequence()
    current_is_star = current_bid[1] == 6
    new_is_star = value == 6

    current_seq_index = None
    new_seq_index = None

    for i, (seq_count, seq_is_star) in enumerate(sequence):
        if seq_count == current_bid[0] and seq_is_star == current_is_star:
            current_seq_index = i
        if seq_count == count and seq_is_star == new_is_star:
            new_seq_index = i

    if current_seq_index is None:
        return False, "Invalid current bid"

    if new_seq_index is None:
        return False, "Invalid bid in wild dice sequence"

    if new_seq_index <= current_seq_index:
        return False, "Bid must increase in sequence"

    return True, "Bid accepted"


def count_dice_for_value(dice_by_profile, value):
    """Count dice matching value. 6s (stars) are wild and count for any non-star bid."""
    total = 0
    for dice in dice_by_profile.values():
        for die in dice:
            if die == value or (die == 6 and value != 6):
                total += 1
    return total
