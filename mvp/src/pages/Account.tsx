import { useNavigate } from "react-router-dom";
import { ProfileChooser } from "../components/ProfileChooser";
import type { Session } from "../domain";
import { profileDestinations } from "../profileOptions";
import { loginProfile } from "../state/orders";
import { useAppDispatch, useAppSelector } from "../store";

export function Account() {
  const session = useAppSelector((state) => state.session);
  const dispatch = useAppDispatch();
  const navigate = useNavigate();

  async function enter(profile: Session, password: string) {
    if (profile !== session || profile !== "guest")
      await dispatch(loginProfile({ profile, password })).unwrap();
    navigate(profileDestinations[profile]);
  }

  return <ProfileChooser session={session} onChoose={enter} />;
}
