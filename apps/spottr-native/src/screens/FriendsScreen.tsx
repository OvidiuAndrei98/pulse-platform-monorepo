import React from 'react';
import {FriendsHome} from '../social/FriendsHome';

export function FriendsScreen() {
  return <FriendsHome />;
}

// Keep the old deep link pointing at the only friend list.
export function FriendsManageScreen() {
  return <FriendsHome manage />;
}
